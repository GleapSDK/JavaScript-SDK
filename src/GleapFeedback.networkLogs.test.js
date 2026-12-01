/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A report copies the logs when it is sent and then waits for its uploads. Logs withdrawn during
// that wait (Gleap.stopNetworkLogger, network logs turned off in the dashboard) must not go out.

const ATTACHED = { type: 'GET', url: 'https://app.test/attached' };
const EARLY_FETCH = { name: 'https://app.test/early', initiatorType: 'fetch', startTime: 10, duration: 5 };
const CAPTURED_URL = 'https://app.test/captured';

let Gleap;
let GleapConfigManager;
let GleapSession;
let GleapTranslationManager;
let GleapFeedback;
let sentRequests;

class FakeXhr extends EventTarget {
  open(method, url) {
    this.url = url;
  }
  setRequestHeader() {}
  send(body) {
    this.body = body;
    sentRequests.push(this);
  }
  getAllResponseHeaders() {
    return '';
  }
  respond(status, responseText = '') {
    this.status = status;
    this.responseText = responseText;
    this.readyState = 4;
    this.onreadystatechange?.();
  }
}

beforeEach(async () => {
  sentRequests = [];
  vi.stubGlobal('SDK_VERSION', '0.0.0-test');
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { headers: { 'content-type': 'application/json' } }))));
  // A class per test: the logger wraps its prototype.
  vi.stubGlobal('XMLHttpRequest', class extends FakeXhr {});
  const getEntriesByType = (type) => (type === 'resource' ? [EARLY_FETCH] : []);
  if (typeof window.performance.getEntriesByType === 'function') {
    vi.spyOn(window.performance, 'getEntriesByType').mockImplementation(getEntriesByType);
  } else {
    vi.stubGlobal('performance', { now: () => 1000, timeOrigin: 1, getEntriesByType });
  }

  vi.resetModules();
  const sdk = await import('./Gleap');
  Gleap = sdk.default;
  ({ GleapConfigManager, GleapSession, GleapTranslationManager } = sdk);
  GleapFeedback = (await import('./GleapFeedback')).default;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const applyConfig = (flowConfig) => GleapConfigManager.getInstance().applyConfig({ flowConfig });

const applyCachedConfig = (flowConfig) => {
  GleapSession.getInstance().sdkKey = 'PROJECT_ID';
  const language = GleapTranslationManager.getInstance().getActiveLanguage();
  localStorage.setItem(`gleap-widget-config-PROJECT_ID-${language}`, JSON.stringify({ flowConfig }));
  GleapConfigManager.getInstance()
    .start()
    .catch(() => {});
  const request = sentRequests.filter((xhr) => xhr.url.includes('/config/PROJECT_ID')).pop();
  return { answer: (serverConfig) => request.respond(200, JSON.stringify({ flowConfig: serverConfig })) };
};

// The report has no screenshot, so nothing of the page is rendered.
const createReport = () => new GleapFeedback('BUG', 'MEDIUM', { description: 'It broke' }, false, { screenshot: true });

const urls = (logs) => logs.map((log) => log.url);
const SNAPSHOT_URLS = [CAPTURED_URL, ATTACHED.url, EARLY_FETCH.name];

// The payload of a report whose logs were copied before `duringUploads` ran.
const payloadAfter = async (duringUploads) => {
  Gleap.attachNetworkLogs([ATTACHED]);
  await window.fetch(CAPTURED_URL);
  const report = createReport();
  const uploads = report.takeSnapshot();
  expect(urls(report.networkLogs)).toEqual(SNAPSHOT_URLS);
  await duringUploads();
  await uploads;
  return report.getData();
};

describe.each([
  ['the app', () => Gleap.startNetworkLogger()],
  ['the dashboard', () => applyConfig({ enableNetworkLogs: true })],
])('a report on a page where %s started network logging', (who, start) => {
  it('keeps the logs as they were when it was sent', async () => {
    start();
    const payload = await payloadAfter(async () => {
      await window.fetch('https://app.test/later');
      Gleap.attachNetworkLogs([{ type: 'GET', url: 'https://app.test/attached-later' }]);
    });

    expect(urls(payload.networkLogs)).toEqual(SNAPSHOT_URLS);
  });

  it('has no network logs when the app stops logging before it goes out', async () => {
    start();
    const payload = await payloadAfter(() => Gleap.stopNetworkLogger());

    expect(payload.networkLogs).toEqual([]);
    expect(payload.formData).toEqual({ description: 'It broke' });
  });

  it('has no network logs when the app stops and restarts logging before it goes out', async () => {
    start();
    const payload = await payloadAfter(async () => {
      Gleap.stopNetworkLogger();
      Gleap.startNetworkLogger();
      await window.fetch('https://app.test/restarted');
    });

    expect(payload.networkLogs).toEqual([]);
  });

  it('has no network logs in the request that is sent after a stop', async () => {
    start();
    Gleap.attachNetworkLogs([ATTACHED]);
    await window.fetch(CAPTURED_URL);
    const isReport = (xhr) => xhr.url.endsWith('/bugs/v2');
    createReport()
      .sendFeedback()
      .catch(() => {});
    expect(sentRequests.filter(isReport)).toEqual([]);
    Gleap.stopNetworkLogger();

    await vi.waitFor(() => expect(sentRequests.filter(isReport)).toHaveLength(1));
    const [request] = sentRequests.filter(isReport);
    expect(JSON.parse(request.body).networkLogs).toEqual([]);
    expect(request.body).not.toContain(CAPTURED_URL);
  });
});

describe('a report on a page where the dashboard started network logging', () => {
  it.each([
    ['false', { enableNetworkLogs: false }],
    ['missing', {}],
  ])('keeps only attached logs when a config with enableNetworkLogs %s arrives before it goes out', async (label, off) => {
    applyConfig({ enableNetworkLogs: true });
    const payload = await payloadAfter(() => applyConfig(off));

    expect(urls(payload.networkLogs)).toEqual([ATTACHED.url]);
  });

  it('keeps only attached logs when a config turns logging off and on again before it goes out', async () => {
    applyConfig({ enableNetworkLogs: true });
    const payload = await payloadAfter(async () => {
      applyConfig({ enableNetworkLogs: false });
      applyConfig({ enableNetworkLogs: true });
      await window.fetch('https://app.test/restarted');
    });

    expect(urls(payload.networkLogs)).toEqual([ATTACHED.url]);
  });

  it('keeps only attached logs when a cached config turns logging off before it goes out', async () => {
    applyConfig({ enableNetworkLogs: true });
    const payload = await payloadAfter(() => applyCachedConfig({ enableNetworkLogs: false }));

    expect(urls(payload.networkLogs)).toEqual([ATTACHED.url]);
  });

  it('has no network logs when the app stops and the dashboard turns logging off', async () => {
    applyConfig({ enableNetworkLogs: true });
    const payload = await payloadAfter(() => {
      Gleap.stopNetworkLogger();
      applyConfig({ enableNetworkLogs: false });
    });

    expect(payload.networkLogs).toEqual([]);
  });

  it('keeps its logs when the same config is applied again', async () => {
    applyConfig({ enableNetworkLogs: true });
    const payload = await payloadAfter(() => applyConfig({ enableNetworkLogs: true }));

    expect(urls(payload.networkLogs)).toEqual(SNAPSHOT_URLS);
  });
});

describe('a report on a page where the app started network logging', () => {
  it('keeps its logs when a config turns logging off, because the app start wins', async () => {
    Gleap.startNetworkLogger();
    const payload = await payloadAfter(() => applyConfig({ enableNetworkLogs: false }));

    expect(urls(payload.networkLogs)).toEqual(SNAPSHOT_URLS);
  });

  it('still leaves the network logs out when it excludes them', async () => {
    Gleap.startNetworkLogger();
    await window.fetch(CAPTURED_URL);
    const report = new GleapFeedback('BUG', 'MEDIUM', {}, false, { screenshot: true, networkLogs: true });
    await report.takeSnapshot();

    expect(report.getData().networkLogs).toBeUndefined();
  });
});

describe('a report when a cached config turns logging off before it goes out', () => {
  beforeEach(() => applyConfig({ enableNetworkLogs: true }));
  const cachedOff = () => applyCachedConfig({ enableNetworkLogs: false });

  it('keeps all its logs when the server says on before that', async () => {
    const payload = await payloadAfter(async () => {
      const server = cachedOff();
      await window.fetch('https://app.test/meanwhile');
      server.answer({ enableNetworkLogs: true });
      await window.fetch('https://app.test/later');
    });

    expect(urls(payload.networkLogs)).toEqual(SNAPSHOT_URLS);
  });

  it('keeps all its logs when that happens twice', async () => {
    const payload = await payloadAfter(() => {
      cachedOff().answer({ enableNetworkLogs: true });
      cachedOff().answer({ enableNetworkLogs: true });
    });

    expect(urls(payload.networkLogs)).toEqual(SNAPSHOT_URLS);
  });

  it.each([
    ['off', { enableNetworkLogs: false }],
    ['nothing about it', {}],
  ])('keeps only attached logs for good when the server says %s', async (label, off) => {
    const payload = await payloadAfter(() => {
      cachedOff().answer(off);
      applyConfig({ enableNetworkLogs: true });
    });

    expect(urls(payload.networkLogs)).toEqual([ATTACHED.url]);
  });

  it('has no network logs when the app stops before the server says on', async () => {
    const payload = await payloadAfter(() => {
      const server = cachedOff();
      Gleap.stopNetworkLogger();
      server.answer({ enableNetworkLogs: true });
    });

    expect(payload.networkLogs).toEqual([]);
  });
});

describe('a report that is sent again because the server answered 413', () => {
  const reportRequests = () => sentRequests.filter((xhr) => xhr.url.endsWith('/bugs/v2'));
  const bodyOf = (xhr) => JSON.parse(xhr.body);

  // The second request of a report; `whileFirstIsOut` runs before the server answers the first.
  const resentAfter = async (whileFirstIsOut, report = createReport()) => {
    Gleap.attachNetworkLogs([ATTACHED]);
    await window.fetch(CAPTURED_URL);
    report.sendFeedback().catch(() => {});
    await vi.waitFor(() => expect(reportRequests()).toHaveLength(1));
    const [first] = reportRequests();
    await whileFirstIsOut();
    first.respond(413);
    await vi.waitFor(() => expect(reportRequests()).toHaveLength(2));
    return reportRequests()[1];
  };

  it('keeps its logs as they were when nothing was withdrawn', async () => {
    Gleap.startNetworkLogger();
    const second = await resentAfter(() => window.fetch('https://app.test/later'));

    expect(urls(bodyOf(reportRequests()[0]).networkLogs)).toEqual(SNAPSHOT_URLS);
    expect(urls(bodyOf(second).networkLogs)).toEqual(SNAPSHOT_URLS);
  });

  it.each([
    ['stops', () => Gleap.stopNetworkLogger()],
    [
      'stops and restarts',
      () => {
        Gleap.stopNetworkLogger();
        Gleap.startNetworkLogger();
      },
    ],
  ])('has no network logs when the app %s logging in between', async (label, withdraw) => {
    Gleap.startNetworkLogger();
    const second = await resentAfter(withdraw);

    expect(urls(bodyOf(reportRequests()[0]).networkLogs)).toEqual(SNAPSHOT_URLS);
    expect(bodyOf(second).networkLogs || []).toEqual([]);
    expect(bodyOf(second).formData).toEqual({ description: 'It broke' });
    [CAPTURED_URL, ATTACHED.url, EARLY_FETCH.name].forEach((url) => expect(second.body).not.toContain(url));
  });

  it('keeps only attached logs when the dashboard turns logging off in between', async () => {
    applyConfig({ enableNetworkLogs: true });
    const second = await resentAfter(() => applyConfig({ enableNetworkLogs: false }));

    expect(urls(bodyOf(second).networkLogs)).toEqual([ATTACHED.url]);
  });

  it('does not add logs that the report excludes', async () => {
    Gleap.startNetworkLogger();
    const excluding = new GleapFeedback('BUG', 'MEDIUM', {}, false, { screenshot: true, networkLogs: true });
    const second = await resentAfter(() => {}, excluding);

    expect(bodyOf(second).networkLogs).toBeUndefined();
  });

  it('leaves the logs out of the third request', async () => {
    Gleap.startNetworkLogger();
    const second = await resentAfter(() => Gleap.stopNetworkLogger());
    second.respond(413);
    await vi.waitFor(() => expect(reportRequests()).toHaveLength(3));

    expect(bodyOf(reportRequests()[2]).networkLogs).toBeUndefined();
  });
});
