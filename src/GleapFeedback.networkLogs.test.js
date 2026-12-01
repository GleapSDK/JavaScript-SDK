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
