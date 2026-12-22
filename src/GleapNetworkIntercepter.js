import { serializeBounded } from './GleapLogFormatter';
import {
  apiUrlBlacklistEntry,
  BODY_NOT_CAPTURED,
  DEFAULT_NETWORK_LOG_BLACKLIST,
  isBlacklistedUrl,
  normalizeStringList,
  sanitizeNetworkLogs,
} from './GleapNetworkLogSanitizer';
import { GleapMethodPatches } from './GleapMethodPatches';
import { GleapNetworkLogPolicy, rememberNetworkLogs } from './GleapNetworkLogPolicy';
import { readResourceLogs } from './GleapResourceTiming';

export const MAX_BODY_SIZE = 150000;
export const BODY_PENDING = '[body pending]';
export const BINARY_BODY_OMITTED = '[binary body omitted]';
export const STREAMING_BODY_OMITTED = '[streaming body omitted]';

// Checked before the text types: text/event-stream contains "text/", stream+json contains "json".
const STREAMING_CONTENT_TYPES = [
  'text/event-stream',
  'application/x-ndjson',
  'application/stream+json',
  'multipart/x-mixed-replace',
  'grpc',
];
const TEXT_CONTENT_TYPES = ['json', 'xml', 'text/', 'javascript', 'x-www-form-urlencoded', 'graphql'];

// Exact byte counts of truncated strings are only computed up to this length.
const MAX_COUNTED_LENGTH = 1000000;
// FormData text fields are shortened so the summary stays parseable (and redactable) JSON.
const MAX_FORM_FIELD_LENGTH = 10000;

/**
 * "stream", "text", "binary", or "unknown" when there is no content type.
 * @param {string} contentType
 */
export const classifyContentType = (contentType) => {
  if (typeof contentType !== 'string' || contentType.trim().length === 0) {
    return 'unknown';
  }
  const value = contentType.toLowerCase();
  for (let i = 0; i < STREAMING_CONTENT_TYPES.length; i++) {
    if (value.indexOf(STREAMING_CONTENT_TYPES[i]) !== -1) {
      return 'stream';
    }
  }
  for (let i = 0; i < TEXT_CONTENT_TYPES.length; i++) {
    if (value.indexOf(TEXT_CONTENT_TYPES[i]) !== -1) {
      return 'text';
    }
  }
  return 'binary';
};

const now = () => {
  try {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
  } catch (exp) {}
  return Date.now();
};

// Internal urls remembered for Resource Timing filtering, and the clock slack for their entries.
const MAX_INTERNAL_URLS = 300;
const INTERNAL_URL_TOLERANCE_MS = 5;
const MAX_REQUESTS_CAP = 70;
const MAX_EXTERNAL_REQUESTS = 70;
const STREAM_READ_TIMEOUT_MS = 30000;

const elapsedSince = (start) => Math.max(0, Math.round(now() - start));

const truncationMarker = (totalBytes, loggedBytes = MAX_BODY_SIZE) =>
  '\n… [truncated, ' + (typeof totalBytes === 'number' ? totalBytes : 'more than ' + loggedBytes) + ' bytes]';

const utf8Length = (text) => {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
};

/**
 * Keeps the first 150 000 characters of a text body and marks the cut.
 * @param {string} text
 */
export const capText = (text) => {
  if (typeof text !== 'string') {
    return '';
  }
  if (text.length <= MAX_BODY_SIZE) {
    return text;
  }
  let end = MAX_BODY_SIZE;
  const lastCode = text.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    // Do not split a surrogate pair.
    end -= 1;
  }
  return text.slice(0, end) + truncationMarker(text.length <= MAX_COUNTED_LENGTH ? utf8Length(text) : undefined);
};

const findHeaderName = (headers, name) => {
  const lowerName = name.toLowerCase();
  const names = Object.keys(headers);
  for (let i = 0; i < names.length; i++) {
    if (names[i].toLowerCase() === lowerName) {
      return names[i];
    }
  }
  return undefined;
};

// Repeated headers (any casing) are joined with ", ", as they are sent.
const appendHeader = (headers, name, value) => {
  const existingName = findHeaderName(headers, name);
  if (existingName !== undefined) {
    headers[existingName] = headers[existingName] + ', ' + value;
  } else {
    headers[name] = value;
  }
};

const getHeader = (headers, name) => {
  const existingName = headers ? findHeaderName(headers, name) : undefined;
  return existingName !== undefined ? headers[existingName] : '';
};

/**
 * Headers instance, [name, value] pairs or a plain object -> { name: "value" }.
 */
export const normalizeHeaders = (input) => {
  const headers = {};
  if (!input || typeof input !== 'object') {
    return headers;
  }
  try {
    if (typeof input.forEach === 'function' && typeof input.get === 'function') {
      input.forEach((value, name) => {
        appendHeader(headers, String(name), String(value));
      });
    } else if (Array.isArray(input)) {
      for (let i = 0; i < input.length; i++) {
        if (input[i] && input[i].length >= 2) {
          appendHeader(headers, String(input[i][0]), String(input[i][1]));
        }
      }
    } else {
      const names = Object.keys(input);
      for (let i = 0; i < names.length; i++) {
        appendHeader(headers, names[i], String(input[names[i]]));
      }
    }
  } catch (exp) {}
  return headers;
};

const parseXhrHeaders = (raw) => {
  const headers = {};
  if (typeof raw !== 'string') {
    return headers;
  }
  const lines = raw.trim().split(/[\r\n]+/);
  for (let i = 0; i < lines.length; i++) {
    const separator = lines[i].indexOf(':');
    if (separator > 0) {
      appendHeader(headers, lines[i].slice(0, separator).trim(), lines[i].slice(separator + 1).trim());
    }
  }
  return headers;
};

/**
 * Resolves a relative request url against the document, as fetch and XHR do.
 */
export const resolveUrl = (url) => {
  const value = String(url);
  try {
    const base =
      typeof document !== 'undefined' && document.baseURI
        ? document.baseURI
        : typeof window !== 'undefined' && window.location
          ? window.location.href
          : undefined;
    return new URL(value, base).href;
  } catch (exp) {
    return value;
  }
};

const createDecoder = (contentType) => {
  const match = /charset\s*=\s*"?([^";\s]+)/i.exec(contentType || '');
  if (match) {
    try {
      return new TextDecoder(match[1]);
    } catch (exp) {}
  }
  return new TextDecoder('utf-8');
};

/**
 * Decodes the head of a body. Without a content type the bytes must be valid UTF-8 text,
 * anything else counts as binary.
 * @param {Uint8Array} bytes
 * @param {object} options
 * @param {string} options.contentType
 * @param {boolean} options.requireUtf8
 * @param {number} [options.totalBytes] full size when known, for the truncation marker
 * @param {boolean} [options.isCut] the body went on after these bytes
 */
const decodeBytes = (bytes, { contentType, requireUtf8, totalBytes, isCut }) => {
  const truncated =
    isCut || bytes.byteLength > MAX_BODY_SIZE || (typeof totalBytes === 'number' && totalBytes > MAX_BODY_SIZE);
  const head = bytes.byteLength > MAX_BODY_SIZE ? bytes.subarray(0, MAX_BODY_SIZE) : bytes;
  let text;
  try {
    // stream: true leaves out a multi-byte character cut at the end of a truncated head.
    if (requireUtf8) {
      text = new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: truncated });
      if (text.indexOf('\u0000') !== -1) {
        return BINARY_BODY_OMITTED;
      }
    } else {
      text = createDecoder(contentType).decode(head, { stream: truncated });
    }
  } catch (exp) {
    return requireUtf8 ? BINARY_BODY_OMITTED : BODY_NOT_CAPTURED;
  }
  if (!truncated) {
    return text;
  }
  return text + truncationMarker(typeof totalBytes === 'number' ? totalBytes : undefined, head.byteLength);
};

/**
 * Reads at most ~150 KB of a stream (a tee'd clone), then cancels it. Never buffers an
 * unbounded body. A body that is still open after 30 seconds (a slow stream without a streaming
 * content type), or when logging stops, is logged as far as it was read.
 * @param {ReadableStream} stream
 * @param {object} options
 * @param {string} options.contentType
 * @param {boolean} options.requireUtf8
 * @param {Set<Function>} options.openReads the running reads, each as a function that ends it
 * @returns {Promise<string>}
 */
const readStreamHead = (stream, { contentType, requireUtf8, openReads }) =>
  new Promise((resolve, reject) => {
    const reader = stream.getReader();
    const chunks = [];
    let received = 0;
    let ended = false;
    let timeout = null;

    const end = (settle) => {
      if (ended) {
        return;
      }
      ended = true;
      clearTimeout(timeout);
      openReads.delete(cutOff);
      settle();
    };

    const decode = (complete) => {
      if (!complete && received === 0) {
        return BODY_NOT_CAPTURED;
      }
      const bytes = new Uint8Array(received);
      let offset = 0;
      for (let i = 0; i < chunks.length; i++) {
        bytes.set(chunks[i], offset);
        offset += chunks[i].byteLength;
      }
      return decodeBytes(bytes, { contentType, requireUtf8, totalBytes: complete ? received : undefined, isCut: !complete });
    };

    const cutOff = () => {
      end(() => resolve(decode(false)));
      try {
        reader.cancel().catch(() => {});
      } catch (exp) {}
    };

    const pump = () => {
      reader.read().then(
        (result) => {
          if (ended) {
            return;
          }
          if (result.done) {
            end(() => resolve(decode(true)));
            return;
          }
          const chunk = result.value;
          if (chunk && chunk.byteLength > 0) {
            chunks.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
            received += chunk.byteLength;
          }
          if (received > MAX_BODY_SIZE) {
            cutOff();
            return;
          }
          pump();
        },
        (error) => end(() => reject(error))
      );
    };

    timeout = setTimeout(cutOff, STREAM_READ_TIMEOUT_MS);
    openReads.add(cutOff);
    pump();
  });

const readBlobHead = (blob, contentType, requireUtf8) => {
  const head = blob.size > MAX_BODY_SIZE ? blob.slice(0, MAX_BODY_SIZE + 1) : blob;
  let reading;
  if (typeof head.arrayBuffer === 'function') {
    reading = head.arrayBuffer();
  } else {
    reading = new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(head);
    });
  }
  return reading.then((buffer) => decodeBytes(new Uint8Array(buffer), { contentType, requireUtf8, totalBytes: blob.size }));
};

const summarizeFormData = (formData) => {
  const summary = {};
  formData.forEach((value, name) => {
    let text;
    if (typeof value === 'string') {
      text = value.length > MAX_FORM_FIELD_LENGTH ? value.slice(0, MAX_FORM_FIELD_LENGTH) + '… [truncated]' : value;
    } else {
      text =
        '[file ' +
        (value && value.name ? value.name : 'blob') +
        ', ' +
        (value && typeof value.size === 'number' ? value.size : 0) +
        ' bytes' +
        (value && value.type ? ', ' + value.type : '') +
        ']';
    }
    if (Object.prototype.hasOwnProperty.call(summary, name)) {
      summary[name] = [].concat(summary[name], text);
    } else {
      Object.defineProperty(summary, name, { value: text, enumerable: true, writable: true, configurable: true });
    }
  });
  return capText(JSON.stringify(summary));
};

const objectTag = (value) => Object.prototype.toString.call(value);

/**
 * A request body as loggable text: { text } or, when it has to be read first,
 * { text: "[body pending]", promise }.
 */
export const describeRequestBody = (body, contentType) => {
  if (body === undefined || body === null) {
    return { text: '' };
  }

  try {
    const kind = classifyContentType(contentType);
    if (kind === 'stream') {
      return { text: STREAMING_BODY_OMITTED };
    }
    if (typeof body === 'string') {
      return { text: kind === 'binary' ? BINARY_BODY_OMITTED : capText(body) };
    }

    const tag = objectTag(body);
    if (tag === '[object URLSearchParams]') {
      return { text: capText(body.toString()) };
    }
    if (tag === '[object FormData]') {
      return { text: summarizeFormData(body) };
    }
    if (tag === '[object ReadableStream]') {
      return { text: STREAMING_BODY_OMITTED };
    }
    if (tag === '[object Blob]' || tag === '[object File]') {
      const blobType = contentType || body.type || '';
      const blobKind = classifyContentType(blobType);
      if (blobKind === 'stream') {
        return { text: STREAMING_BODY_OMITTED };
      }
      if (blobKind === 'binary') {
        return { text: BINARY_BODY_OMITTED };
      }
      return { text: BODY_PENDING, promise: readBlobHead(body, blobType, blobKind === 'unknown') };
    }
    if (tag === '[object ArrayBuffer]' || (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(body))) {
      if (kind === 'binary') {
        return { text: BINARY_BODY_OMITTED };
      }
      const bytes =
        tag === '[object ArrayBuffer]'
          ? new Uint8Array(body)
          : new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
      return { text: decodeBytes(bytes, { contentType, requireUtf8: kind === 'unknown', totalBytes: bytes.byteLength }) };
    }
    if (tag === '[object Document]' || tag === '[object HTMLDocument]' || tag === '[object XMLDocument]') {
      return { text: BODY_NOT_CAPTURED };
    }

    // fetch and XHR send any other value as its string form.
    return { text: kind === 'binary' ? BINARY_BODY_OMITTED : capText(String(body)) };
  } catch (exp) {
    return { text: BODY_NOT_CAPTURED };
  }
};

// The body of a Request passed to fetch(), read from a clone taken before fetch consumes it.
const describeRequestObjectBody = (request, { method, contentType, openReads }) => {
  if (method === 'GET' || method === 'HEAD' || request.body === null) {
    return { text: '' };
  }
  const kind = classifyContentType(contentType);
  if (kind === 'stream') {
    return { text: STREAMING_BODY_OMITTED };
  }
  if (kind === 'binary') {
    return { text: BINARY_BODY_OMITTED };
  }
  if (request.bodyUsed) {
    return { text: BODY_NOT_CAPTURED };
  }

  const clone = request.clone();
  if (clone.body && typeof clone.body.getReader === 'function') {
    return {
      text: BODY_PENDING,
      promise: readStreamHead(clone.body, { contentType, requireUtf8: kind === 'unknown', openReads }),
    };
  }
  // Browsers without request streams hold the body in memory already.
  return {
    text: BODY_PENDING,
    promise: clone.arrayBuffer().then((buffer) => {
      const bytes = new Uint8Array(buffer);
      return bytes.byteLength === 0
        ? ''
        : decodeBytes(bytes, { contentType, requireUtf8: kind === 'unknown', totalBytes: bytes.byteLength });
    }),
  };
};

const applyBody = (target, field, body) => {
  target[field] = body.text;
  if (body.promise) {
    body.promise.then(
      (text) => {
        target[field] = text;
      },
      () => {
        target[field] = BODY_NOT_CAPTURED;
      }
    );
  }
};

const describeError = (error) => {
  try {
    if (error && typeof error === 'object') {
      const name = error.name ? String(error.name) : 'Error';
      const message = error.message ? String(error.message) : '';
      return message ? name + ': ' + message : name;
    }
    return String(error);
  } catch (exp) {
    return 'Error';
  }
};

const xhrFailureText = (failure, xhr) => {
  if (failure === 'abort') {
    return 'AbortError: The request was aborted.';
  }
  if (failure === 'timeout') {
    return 'TimeoutError: The request timed out' + (xhr.timeout ? ' after ' + xhr.timeout + ' ms.' : '.');
  }
  if (typeof failure === 'string' && failure.indexOf(':') !== -1) {
    return failure;
  }
  // XHR does not say why (offline, DNS, CORS, ...).
  return 'NetworkError: The request failed.';
};

const describeXhrResponse = (xhr, headers) => {
  const kind = classifyContentType(getHeader(headers, 'content-type'));
  if (kind === 'stream') {
    return STREAMING_BODY_OMITTED;
  }

  const responseType = xhr.responseType;
  if (responseType === '' || responseType === 'text') {
    if (kind === 'binary') {
      return BINARY_BODY_OMITTED;
    }
    const text = xhr.responseText;
    if (typeof text !== 'string') {
      return '';
    }
    if (kind === 'unknown' && text.slice(0, MAX_BODY_SIZE).indexOf('\u0000') !== -1) {
      return BINARY_BODY_OMITTED;
    }
    return capText(text);
  }
  if (responseType === 'json') {
    if (xhr.response === null || xhr.response === undefined) {
      return '';
    }
    const serialized = serializeBounded(xhr.response, MAX_BODY_SIZE);
    return serialized.truncated ? serialized.text + truncationMarker() : serialized.text;
  }
  if (responseType === 'document') {
    return BODY_NOT_CAPTURED;
  }
  return BINARY_BODY_OMITTED;
};

class GleapNetworkIntercepter {
  requestId = 0;
  requests = {};
  externalRequests = [];
  maxRequests = 30;
  localFilters = [];
  remoteFilters = [];
  localBlacklist = [];
  sdkApiUrlEntry = null;
  remoteBlacklist = [];
  initialized = false;
  stopped = false;
  policy = new GleapNetworkLogPolicy();
  patches = new GleapMethodPatches();
  // Goes up with each stop: a request from an earlier run is neither finished nor read.
  captureRun = 0;
  xhrStates = null;
  loadAllResources = false;
  // The SDK's own downloads (screenshot assets): XHRs that are never recorded, and urls whose
  // Resource Timing entries from that moment on are left out.
  internalXhrs = typeof WeakSet !== 'undefined' ? new WeakSet() : null;
  internalUrls = new Map();
  // Bodies still being read, each as a function that ends the read.
  openReads = new Set();

  // GleapNetworkIntercepter singleton
  static instance;
  static getInstance() {
    if (!this.instance) {
      this.instance = new GleapNetworkIntercepter();
    }
    return this.instance;
  }

  /**
   * Keeps one of the SDK's own requests out of the network logs (e.g. the images a screenshot
   * downloads), so a failing asset download never reads as the app's failed request.
   * @param {string} url
   * @param {XMLHttpRequest} [xhr] call before xhr.open(); that request is not recorded
   * @param {number} [since] performance.now() of the first download; defaults to now
   */
  ignoreInternalRequest(url, xhr, since) {
    try {
      if (xhr && this.internalXhrs) {
        this.internalXhrs.add(xhr);
      }
      if (!url) {
        return;
      }
      const key = resolveUrl(url);
      const start = typeof since === 'number' && isFinite(since) ? since : now();
      const previous = this.internalUrls.get(key);
      this.internalUrls.delete(key);
      this.internalUrls.set(key, typeof previous === 'number' ? Math.min(previous, start) : start);
      // Bounded: drop the oldest marks.
      while (this.internalUrls.size > MAX_INTERNAL_URLS) {
        this.internalUrls.delete(this.internalUrls.keys().next().value);
      }
    } catch (exp) {}
  }

  isInternalResource(resource) {
    const since = this.internalUrls.get(resource.name);
    return typeof since === 'number' && resource.startTime >= since - INTERNAL_URL_TOLERANCE_MS;
  }

  setLoadAllResources(loadAllResources) {
    this.loadAllResources = loadAllResources;
  }

  /**
   * Replaces the externally attached network logs (Gleap.attachNetworkLogs).
   * @param {Array} requests
   */
  setExternalRequests(requests) {
    const result = [];
    if (Array.isArray(requests) && this.policy.allowsAttached()) {
      for (let i = Math.max(0, requests.length - MAX_EXTERNAL_REQUESTS); i < requests.length; i++) {
        try {
          // A copy: the report must not change when the app mutates its array, and an entry
          // that cannot be serialized would break the whole report.
          const copy = JSON.parse(JSON.stringify(requests[i]));
          if (copy && typeof copy === 'object' && !Array.isArray(copy)) {
            result.push(copy);
          }
        } catch (exp) {}
      }
    }
    this.externalRequests = result;
  }

  /**
   * The captured, attached and (timing only) resource requests, blacklisted entries dropped
   * and redacted with the current settings.
   * @returns {Array}
   */
  getRequests() {
    try {
      const requests = [];
      const ids = this.policy.allowsCapture() ? Object.keys(this.requests) : [];
      for (let i = 0; i < ids.length; i++) {
        if (this.requests[ids[i]]) {
          requests.push(this.requests[ids[i]]);
        }
      }
      const attached = Array.isArray(this.externalRequests) ? this.externalRequests : [];
      for (let i = 0; i < attached.length; i++) {
        requests.push(attached[i]);
      }

      return rememberNetworkLogs({
        logs: this.sanitize(requests.concat(this.getResourceRequests(requests))),
        policy: this.policy,
        readAttached: () => this.sanitize(attached),
      });
    } catch (exp) {
      return [];
    }
  }

  sanitize(logs) {
    return sanitizeNetworkLogs(logs, { propsToIgnore: this.getFilters(), blacklist: this.getBlacklist() });
  }

  // Timing-only entries from the Resource Timing API for requests the logger did not capture
  // (sent before it started, or every resource with sendNetworkResources).
  getResourceRequests(capturedRequests) {
    if (!this.policy.allowsResources()) {
      return [];
    }
    let result = [];
    try {
      const capturedUrls = {};
      for (let i = 0; i < capturedRequests.length; i++) {
        const request = capturedRequests[i];
        if (request && typeof request.url === 'string') {
          capturedUrls['url:' + resolveUrl(request.url)] = true;
        }
      }

      // Blacklisted resources (the SDK's own requests) are skipped before the cap below.
      const blacklist = this.getBlacklist();
      result = readResourceLogs({
        includeAll: this.loadAllResources,
        since: this.policy.resourcesSince,
        isExcluded: (resource) =>
          capturedUrls['url:' + resource.name] ||
          isBlacklistedUrl(resource.name, blacklist) ||
          this.isInternalResource(resource),
      });
    } catch (exp) {}

    return result.length > this.maxRequests ? result.slice(result.length - this.maxRequests) : result;
  }

  setMaxRequests(maxRequests) {
    const numeric = Number(maxRequests);
    if (!Number.isFinite(numeric)) {
      return;
    }
    this.maxRequests = Math.max(0, Math.min(MAX_REQUESTS_CAP, Math.floor(numeric)));
    this.cleanRequests();
  }

  /**
   * Pauses logging, e.g. while a screenshot downloads assets. Unlike stopByApp, it keeps the logs.
   */
  setStopped(stopped) {
    this.stopped = stopped;
  }

  /**
   * Props to remove from logged requests, set by Gleap.setNetworkLogPropsToIgnore.
   * Each call replaces the previous list.
   */
  setFilters(filters) {
    this.localFilters = normalizeStringList(filters);
  }

  /**
   * Props to remove from logged requests, from the project settings (replaced on each config apply).
   */
  setRemoteFilters(filters) {
    this.remoteFilters = normalizeStringList(filters);
  }

  /**
   * Urls (substrings) to leave out of the logs, set by Gleap.setNetworkLogsBlacklist.
   * Each call replaces the previous list.
   */
  setBlacklist(blacklist) {
    this.localBlacklist = normalizeStringList(blacklist);
  }

  /**
   * Urls (substrings) to leave out of the logs, from the project settings (replaced on each config apply).
   */
  setRemoteBlacklist(blacklist) {
    this.remoteBlacklist = normalizeStringList(blacklist);
  }

  getFilters() {
    return normalizeStringList(this.remoteFilters.concat(this.localFilters));
  }

  /**
   * A custom api url (Gleap.setApiUrl): the SDK's own calls through it are left out like api.gleap.io.
   */
  setSdkApiUrl(apiUrl) {
    // Resolved, because the logged urls are: "/api" on its own would match the app's requests too.
    this.sdkApiUrlEntry = apiUrlBlacklistEntry(typeof apiUrl === 'string' && apiUrl.trim() ? resolveUrl(apiUrl.trim()) : null);
  }

  getBlacklist() {
    return normalizeStringList(
      DEFAULT_NETWORK_LOG_BLACKLIST.concat(this.sdkApiUrlEntry ? [this.sdkApiUrlEntry] : [], this.remoteBlacklist, this.localBlacklist)
    );
  }

  isCapturing() {
    return this.initialized && !this.stopped && this.policy.allowsCapture();
  }

  cleanRequests() {
    var keys = Object.keys(this.requests);
    if (keys.length > this.maxRequests) {
      var keysToRemove = keys.slice(0, keys.length - this.maxRequests);
      for (var i = 0; i < keysToRemove.length; i++) {
        delete this.requests[keysToRemove[i]];
      }
    }
  }

  // Blacklisted urls (the SDK's own traffic included) are not recorded at all, so they never
  // take a slot of the ring buffer. getRequests filters again with the settings at that time.
  createRequest(method, url) {
    if (isBlacklistedUrl(url, this.getBlacklist())) {
      return null;
    }

    const request = {
      date: new Date().toISOString(),
      type: method,
      url: url,
      request: {
        headers: {},
        payload: '',
      },
    };
    this.requests[++this.requestId] = request;
    this.cleanRequests();
    return request;
  }

  /**
   * Gleap.startNetworkLogger: also ends a stop and wins over the dashboard setting.
   */
  startByApp() {
    this.policy.startByApp(now());
    this.start();
  }

  /**
   * Gleap.stopNetworkLogger: no network data is kept or sent until startByApp.
   */
  stopByApp() {
    this.policy.stopByApp();
    this.requests = {};
    this.externalRequests = [];
    this.stop();
  }

  /**
   * The project's network log setting, on each config apply. A cached off only holds the logs
   * back: the server's config decides whether they are deleted.
   * @param {object} setting
   * @param {boolean} [setting.enabled]
   * @param {boolean} setting.isCached
   */
  setEnabledByDashboard({ enabled, isCached }) {
    this.policy.setDashboardSetting({ enabled, isCached, time: now() });
    if (this.policy.allowsCapture()) {
      this.start();
    } else if (!isCached) {
      this.stop();
      this.requests = {};
    }
  }

  /**
   * Gleap.destroy: logs are held back until the next project's settings are known.
   */
  destroy() {
    this.policy.setDashboardSetting({ enabled: false, isCached: true, time: now() });
    this.stop();
  }

  start() {
    if (this.initialized || !this.policy.allowsCapture()) {
      return;
    }

    this.initialized = true;
    try {
      this.interceptXhr();
    } catch (exp) {}
    try {
      this.interceptFetch();
    } catch (exp) {}
  }

  stop() {
    this.openReads.forEach((cutOff) => cutOff());
    if (!this.initialized) {
      return;
    }
    this.initialized = false;
    this.captureRun += 1;
    this.patches.restore();
  }

  patchMethod(patch) {
    try {
      this.patches.install(patch);
    } catch (exp) {}
  }

  interceptFetch() {
    if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
      return;
    }

    this.patchMethod({ target: window, name: 'fetch', wrap: (originalFetch, isActive) => this.wrapFetch(originalFetch, isActive) });
  }

  wrapFetch(originalFetch, isActive) {
    const self = this;
    return function (input, init) {
      if (!isActive() || !self.isCapturing()) {
        return originalFetch.apply(this, arguments);
      }

      let started = null;
      try {
        started = self.startFetch(input, init);
      } catch (exp) {}

      let promise;
      try {
        promise = originalFetch.apply(this, arguments);
      } catch (error) {
        if (started) {
          try {
            self.failFetch(started, error);
          } catch (exp) {}
        }
        throw error;
      }

      // Pass the outcome through unchanged. A rejection handler on the app's own promise would
      // mark it as handled, so a failing request the app never awaits would no longer reach
      // `unhandledrejection` (and error trackers); the chained promise rethrows instead.
      if (started && promise && typeof promise.then === 'function') {
        try {
          return promise.then(
            (response) => {
              try {
                self.finishFetch(started, response);
              } catch (exp) {}
              return response;
            },
            (error) => {
              try {
                self.failFetch(started, error);
              } catch (exp) {}
              throw error;
            }
          );
        } catch (exp) {}
      }
      return promise;
    };
  }

  startFetch(input, init) {
    const start = now();
    const isRequestObject = typeof Request !== 'undefined' && input instanceof Request;
    let method = init && init.method ? init.method : isRequestObject ? input.method : 'GET';
    method = String(method || 'GET').toUpperCase();

    const request = this.createRequest(method, resolveUrl(isRequestObject ? input.url : input));
    if (!request) {
      return null;
    }

    // Headers in init replace the ones of a Request, as in fetch.
    request.request.headers = normalizeHeaders(
      init && init.headers !== undefined ? init.headers : isRequestObject ? input.headers : undefined
    );

    const contentType = getHeader(request.request.headers, 'content-type');
    let body = { text: '' };
    try {
      if (init && init.body !== undefined && init.body !== null) {
        body = describeRequestBody(init.body, contentType);
      } else if (isRequestObject) {
        body = describeRequestObjectBody(input, { method, contentType, openReads: this.openReads });
      }
    } catch (exp) {
      body = { text: BODY_NOT_CAPTURED };
    }
    applyBody(request.request, 'payload', body);

    return { request: request, start: start, run: this.captureRun };
  }

  finishFetch(started, response) {
    if (started.run !== this.captureRun) {
      return;
    }
    const request = started.request;
    request.duration = elapsedSince(started.start);
    request.success = true;

    const headers = normalizeHeaders(response && response.headers);
    const record = {
      status: response ? response.status : 0,
      statusText: response && response.statusText ? response.statusText : '',
      headers: headers,
      responseText: BODY_PENDING,
    };
    request.response = record;

    const setText = (text) => {
      record.responseText = text;
    };

    try {
      if (!response || response.type === 'opaque' || response.type === 'opaqueredirect') {
        return setText(BODY_NOT_CAPTURED);
      }
      if (response.body === null) {
        return setText('');
      }

      const contentType = getHeader(headers, 'content-type');
      const kind = classifyContentType(contentType);
      if (kind === 'stream') {
        return setText(STREAMING_BODY_OMITTED);
      }
      if (kind === 'binary') {
        return setText(BINARY_BODY_OMITTED);
      }

      // Read a clone, never the app's response, and at most ~150 KB of it.
      const clone = response.clone();
      if (clone.body && typeof clone.body.getReader === 'function') {
        readStreamHead(clone.body, {
          contentType,
          requireUtf8: kind === 'unknown',
          openReads: this.openReads,
        }).then(setText, () => setText(BODY_NOT_CAPTURED));
        return;
      }

      // Without response streams only a small body of known size is read in full.
      const contentLength = parseInt(getHeader(headers, 'content-length'), 10);
      if (typeof clone.text === 'function' && contentLength >= 0 && contentLength <= MAX_BODY_SIZE) {
        clone.text().then(
          (text) => setText(capText(text)),
          () => setText(BODY_NOT_CAPTURED)
        );
        return;
      }
      setText(BODY_NOT_CAPTURED);
    } catch (exp) {
      setText(BODY_NOT_CAPTURED);
    }
  }

  failFetch(started, error) {
    if (started.run !== this.captureRun) {
      return;
    }
    const request = started.request;
    request.duration = elapsedSince(started.start);
    request.success = false;
    request.response = {
      errorText: describeError(error),
    };
  }

  interceptXhr() {
    if (typeof XMLHttpRequest === 'undefined' || typeof WeakMap === 'undefined') {
      return;
    }

    const self = this;
    const proto = XMLHttpRequest.prototype;
    // Kept over a stop and restart: a wrapper buried under one of the page's works on with the new ones.
    const states = (this.xhrStates = this.xhrStates || new WeakMap());

    // Logging must never alter or break the request: every hook is guarded and always calls
    // the native method with the original arguments.
    this.patchMethod({
      target: proto,
      name: 'open',
      wrap: (nativeOpen, isActive) =>
        function (method, url) {
          try {
            if (isActive()) {
              self.onXhrOpen(states, this, method, url);
            }
          } catch (exp) {}
          return nativeOpen.apply(this, arguments);
        },
    });

    this.patchMethod({
      target: proto,
      name: 'setRequestHeader',
      wrap: (nativeSetRequestHeader, isActive) =>
        function (name, value) {
          try {
            const state = states.get(this);
            if (isActive() && state && state.capture && !state.request) {
              appendHeader(state.headers, String(name), String(value));
            }
          } catch (exp) {}
          return nativeSetRequestHeader.apply(this, arguments);
        },
    });

    this.patchMethod({ target: proto, name: 'send', wrap: (nativeSend, isActive) => this.wrapXhrSend({ nativeSend, isActive, states }) });
  }

  wrapXhrSend({ nativeSend, isActive, states }) {
    const self = this;
    return function (body) {
      let created = false;
      try {
        created = isActive() && self.onXhrSend(states, this, body);
      } catch (exp) {}
      try {
        return nativeSend.apply(this, arguments);
      } catch (error) {
        // Synchronous requests throw instead of firing error events.
        if (created) {
          try {
            self.finishXhr(this, states.get(this), describeError(error));
          } catch (exp) {}
        }
        throw error;
      }
    };
  }

  onXhrOpen(states, xhr, method, url) {
    let state = states.get(xhr);
    if (!state) {
      state = { listening: false };
      states.set(xhr, state);
    }

    // open() on a used XHR drops the previous request without firing further events. When it
    // is called from a handler of the finished request (readyState DONE), that one completed.
    if (state.request && !state.finished) {
      const replaced = xhr.readyState === 4 ? undefined : 'AbortError: The request was replaced by a new one.';
      this.finishXhr(xhr, state, replaced);
    }

    state.request = null;
    state.run = this.captureRun;
    state.finished = false;
    state.failure = null;
    state.headersAt = null;
    state.method = String(method || 'GET').toUpperCase();
    state.url = resolveUrl(url);
    state.headers = {};
    state.capture =
      this.isCapturing() &&
      !(this.internalXhrs && this.internalXhrs.has(xhr)) &&
      !isBlacklistedUrl(state.url, this.getBlacklist());

    if (state.capture && !state.listening) {
      state.listening = true;
      this.listenToXhr(xhr, state);
    }
  }

  // One set of listeners per XHR instance, however often it is reused. The end events of a
  // request are dispatched while readyState is DONE; when an app handler that ran before ours
  // already re-opened the XHR for the next request, they belong to the old one and are skipped.
  listenToXhr(xhr, state) {
    const self = this;
    const setFailure = (failure) => () => {
      if (xhr.readyState === 4) {
        state.failure = failure;
      }
    };
    xhr.addEventListener('readystatechange', () => {
      try {
        if (xhr.readyState === 2 && state.request && !state.finished) {
          self.recordXhrHeaders(xhr, state);
        }
      } catch (exp) {}
    });
    xhr.addEventListener('error', setFailure('error'));
    xhr.addEventListener('abort', setFailure('abort'));
    xhr.addEventListener('timeout', setFailure('timeout'));
    xhr.addEventListener('loadend', () => {
      try {
        if (xhr.readyState === 4) {
          self.finishXhr(xhr, state);
        }
      } catch (exp) {}
    });
  }

  // Returns true when this call started recording a request.
  onXhrSend(states, xhr, body) {
    const state = states.get(xhr);
    if (!state || !state.capture || state.request || state.run !== this.captureRun || !this.isCapturing()) {
      return false;
    }

    const start = now();
    const request = this.createRequest(state.method, state.url);
    if (!request) {
      state.capture = false;
      return false;
    }

    request.request.headers = Object.assign({}, state.headers);
    const hasBody = state.method !== 'GET' && state.method !== 'HEAD';
    applyBody(
      request.request,
      'payload',
      hasBody ? describeRequestBody(body, getHeader(state.headers, 'content-type')) : { text: '' }
    );

    state.request = request;
    state.start = start;
    return true;
  }

  recordXhrHeaders(xhr, state) {
    if (state.run !== this.captureRun) {
      return;
    }
    state.headersAt = now();
    const request = state.request;
    request.duration = Math.max(0, Math.round(state.headersAt - state.start));
    request.success = true;
    request.response = {
      status: xhr.status,
      statusText: xhr.statusText || '',
      headers: parseXhrHeaders(xhr.getAllResponseHeaders()),
      responseText: BODY_PENDING,
    };
  }

  finishXhr(xhr, state, errorText) {
    if (!state || !state.request || state.finished) {
      return;
    }
    state.finished = true;
    if (state.run !== this.captureRun) {
      return;
    }

    const request = state.request;
    const failure = errorText || state.failure || (xhr.status === 0 ? 'error' : null);
    if (failure) {
      request.duration = elapsedSince(state.start);
      request.success = false;
      request.response = {
        errorText: xhrFailureText(failure, xhr),
      };
      return;
    }

    request.duration = state.headersAt ? Math.max(0, Math.round(state.headersAt - state.start)) : elapsedSince(state.start);
    request.success = true;
    const headers = parseXhrHeaders(xhr.getAllResponseHeaders());
    let responseText;
    try {
      responseText = describeXhrResponse(xhr, headers);
    } catch (exp) {
      responseText = BODY_NOT_CAPTURED;
    }
    request.response = {
      status: xhr.status,
      statusText: xhr.statusText || '',
      headers: headers,
      responseText: responseText,
    };
  }
}

export default GleapNetworkIntercepter;
