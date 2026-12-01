/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Logs and timelines of capture requests are read when the customer captures and sent when they
// press Send. Network logs withdrawn in between (Gleap.stopNetworkLogger, network logs turned off in
// the dashboard) must not go out.

const CAPTURED_URL = 'https://app.test/captured';
const MINUTE = 60 * 1000;

let Gleap;
let GleapConfigManager;
let GleapSession;
let GleapTranslationManager;
let api;
let sentRequests;

const createFakeXhr = () =>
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
  };

beforeEach(async () => {
  sentRequests = [];
  vi.stubGlobal('SDK_VERSION', '0.0.0-test');
  // The body goes out as plain JSON.
  vi.stubGlobal('CompressionStream', undefined);
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 500 }))));
  vi.stubGlobal('XMLHttpRequest', createFakeXhr());

  vi.resetModules();
  const sdk = await import('./Gleap');
  Gleap = sdk.default;
  ({ GleapConfigManager, GleapSession, GleapTranslationManager } = sdk);
  api = await import('./GleapCaptureApi');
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

const readText = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsText(blob);
  });

// What reaches the server when the bundle is posted.
const post = async (bundle) => {
  const isLogs = (xhr) => xhr.url.endsWith('/v3/shared/capture-requests/cr-1/logs');
  api.postCaptureLogs('cr-1', bundle);
  await vi.waitFor(() => expect(sentRequests.filter(isLogs)).toHaveLength(1));
  return JSON.parse(await readText(sentRequests.find(isLogs).body));
};

const urls = (logs) => logs.map((log) => log.url);
const iso = (time) => new Date(time).toISOString();
const attachedAt = (name, time) => ({ type: 'GET', url: `https://app.test/${name}`, ...(time ? { date: iso(time) } : {}) });

describe('a log bundle without a recording window', () => {
  const build = async (include) => {
    Gleap.attachNetworkLogs([attachedAt('attached')]);
    Gleap.log('hello');
    await window.fetch(CAPTURED_URL);
    return api.buildLogsBundle({ include, deviceId: 'web-1' });
  };

  it('goes out as it was built when nothing was withdrawn', async () => {
    Gleap.startNetworkLogger();
    const bundle = await build();
    const built = JSON.parse(JSON.stringify(bundle));
    await window.fetch('https://app.test/later');
    const sent = await post(bundle);

    expect(urls(sent.networkLogs)).toEqual([CAPTURED_URL, 'https://app.test/attached']);
    expect(sent).toEqual(built);
  });

  it.each([
    ['stopped', () => Gleap.stopNetworkLogger()],
    [
      'stopped and restarted',
      async () => {
        Gleap.stopNetworkLogger();
        Gleap.startNetworkLogger();
        Gleap.attachNetworkLogs([attachedAt('attached-later')]);
        await window.fetch('https://app.test/restarted');
      },
    ],
  ])('carries no network logs when the app %s logging before it is posted', async (label, withdraw) => {
    Gleap.startNetworkLogger();
    const bundle = await build();
    const { networkLogs, ...others } = JSON.parse(JSON.stringify(bundle));
    expect(urls(networkLogs)).toEqual([CAPTURED_URL, 'https://app.test/attached']);
    await withdraw();
    const sent = await post(bundle);

    expect(sent).toEqual({ ...others, networkLogs: [] });
    expect(sent.consoleLog.map((entry) => entry.log)).toContain('hello');
  });

  it('carries no network logs after a stop when it has a replay', async () => {
    Gleap.startNetworkLogger();
    const bundle = await build();
    bundle.webReplay = { startDate: 1, events: [{ type: 4, data: { href: 'https://app.test' } }], packed: false, type: 'rrweb' };
    Gleap.stopNetworkLogger();
    const sent = await post(bundle);

    expect(sent.networkLogs).toEqual([]);
    expect(sent.webReplay.events).toHaveLength(1);
  });

  it('carries only attached logs when the dashboard turns logging off, also when it is on again', async () => {
    applyConfig({ enableNetworkLogs: true });
    const bundle = await build();
    applyConfig({ enableNetworkLogs: false });
    applyConfig({ enableNetworkLogs: true });
    const sent = await post(bundle);

    expect(urls(sent.networkLogs)).toEqual(['https://app.test/attached']);
  });

  it('carries only attached logs when the server confirms a cached off', async () => {
    applyConfig({ enableNetworkLogs: true });
    const bundle = await build();
    applyCachedConfig({ enableNetworkLogs: false }).answer({ enableNetworkLogs: false });

    expect(urls((await post(bundle)).networkLogs)).toEqual(['https://app.test/attached']);
  });

  it('keeps its logs when the server corrects a cached off', async () => {
    applyConfig({ enableNetworkLogs: true });
    const bundle = await build();
    applyCachedConfig({ enableNetworkLogs: false }).answer({ enableNetworkLogs: true });

    expect(urls((await post(bundle)).networkLogs)).toEqual([CAPTURED_URL, 'https://app.test/attached']);
  });

  it('keeps its logs when the dashboard turns logging off after an app start', async () => {
    Gleap.startNetworkLogger();
    const bundle = await build();
    applyConfig({ enableNetworkLogs: false });

    expect(urls((await post(bundle)).networkLogs)).toEqual([CAPTURED_URL, 'https://app.test/attached']);
  });

  it('does not add network logs that were not asked for', async () => {
    Gleap.startNetworkLogger();
    const bundle = await build({ networkLogs: false });
    Gleap.stopNetworkLogger();

    expect(await post(bundle)).not.toHaveProperty('networkLogs');
  });
});

describe('a log bundle of a recording window', () => {
  const build = async () => {
    const now = Date.now();
    const windowStart = now - 10 * MINUTE;
    Gleap.attachNetworkLogs([
      attachedAt('long-before', windowStart - MINUTE),
      attachedAt('in-window', windowStart + MINUTE),
      attachedAt('paused', windowStart + 3 * MINUTE),
      attachedAt('after-window', now + 10 * MINUTE),
      attachedAt('undated'),
    ]);
    await window.fetch(CAPTURED_URL);
    return api.buildLogsBundle({
      windowStart,
      windowEnd: now + MINUTE,
      pauses: [[windowStart + 2 * MINUTE, windowStart + 4 * MINUTE]],
    });
  };
  const ATTACHED_IN_WINDOW = ['https://app.test/in-window', 'https://app.test/undated'];

  it('goes out as it was built when nothing was withdrawn', async () => {
    Gleap.startNetworkLogger();

    expect(urls((await post(await build())).networkLogs)).toEqual([CAPTURED_URL, ...ATTACHED_IN_WINDOW]);
  });

  it('carries no network logs when the app stopped logging before it is posted', async () => {
    Gleap.startNetworkLogger();
    const bundle = await build();
    Gleap.stopNetworkLogger();
    Gleap.startNetworkLogger();

    expect((await post(bundle)).networkLogs).toEqual([]);
  });

  it('carries only attached logs of the window, without its pauses, when the dashboard turns logging off', async () => {
    applyConfig({ enableNetworkLogs: true });
    const bundle = await build();
    applyConfig({ enableNetworkLogs: false });

    expect(urls((await post(bundle)).networkLogs)).toEqual(ATTACHED_IN_WINDOW);
  });
});

describe('the timeline of a recording', () => {
  let recorder;

  beforeEach(async () => {
    recorder = await import('./GleapCaptureRecorder');
  });

  // A stopped recording with a click, a console error and a failed request.
  const record = async () => {
    const startedAt = Date.now() - MINUTE;
    const timeline = new recorder.CaptureTimeline({});
    timeline.start(startedAt);
    timeline.add('click', 'Clicked button "Pay"', startedAt + 1000);
    Gleap.log('It broke', 'ERROR');
    await window.fetch(CAPTURED_URL);
    return timeline.stop(Date.now() + 1000);
  };
  const typesOf = (entries) => entries.map((entry) => entry.type).sort();
  const ALL_TYPES = ['click', 'error', 'network-error'];
  const WITHOUT_FAILURES = ['click', 'error'];

  it('stays as it is when nothing was withdrawn', async () => {
    Gleap.startNetworkLogger();
    const entries = await record();
    await window.fetch('https://app.test/later');

    expect(typesOf(entries)).toEqual(ALL_TYPES);
    expect(recorder.withoutWithdrawnFailures(entries)).toEqual(entries);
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
  ])('loses the failed requests, and nothing else, when the app %s logging', async (label, withdraw) => {
    Gleap.startNetworkLogger();
    const entries = await record();
    const others = entries.filter((entry) => entry.type !== 'network-error');
    withdraw();

    expect(recorder.withoutWithdrawnFailures(entries)).toEqual(others);
    expect(typesOf(others)).toEqual(WITHOUT_FAILURES);
  });

  it.each([
    ['off', () => applyConfig({ enableNetworkLogs: false })],
    [
      'off and on again',
      () => {
        applyConfig({ enableNetworkLogs: false });
        applyConfig({ enableNetworkLogs: true });
      },
    ],
    ['off in the cached config and the server confirms it', () => applyCachedConfig({ enableNetworkLogs: false }).answer({})],
  ])('loses the failed requests, and nothing else, when the dashboard turns logging %s', async (label, withdraw) => {
    applyConfig({ enableNetworkLogs: true });
    const entries = await record();
    expect(typesOf(entries)).toEqual(ALL_TYPES);
    withdraw();

    expect(typesOf(recorder.withoutWithdrawnFailures(entries))).toEqual(WITHOUT_FAILURES);
  });

  it('keeps the failed requests when the server corrects a cached off', async () => {
    applyConfig({ enableNetworkLogs: true });
    const entries = await record();
    applyCachedConfig({ enableNetworkLogs: false }).answer({ enableNetworkLogs: true });

    expect(typesOf(recorder.withoutWithdrawnFailures(entries))).toEqual(ALL_TYPES);
  });

  it('keeps the failed requests when the dashboard turns logging off after an app start', async () => {
    Gleap.startNetworkLogger();
    const entries = await record();
    applyConfig({ enableNetworkLogs: false });

    expect(typesOf(recorder.withoutWithdrawnFailures(entries))).toEqual(ALL_TYPES);
  });

  it('keeps the failed requests of a recording that stopped after the withdrawal', async () => {
    Gleap.startNetworkLogger();
    await window.fetch('https://app.test/withdrawn');
    Gleap.stopNetworkLogger();
    Gleap.startNetworkLogger();
    const entries = await record();

    expect(typesOf(recorder.withoutWithdrawnFailures(entries))).toEqual(ALL_TYPES);
  });

  it('may be empty', () => {
    Gleap.stopNetworkLogger();

    expect(recorder.withoutWithdrawnFailures([])).toEqual([]);
  });

  describe('when the customer sends the recording', () => {
    const ui = () =>
      new Proxy({}, {
        get: () => () => null,
      });

    // A recording in its review, its file already uploaded.
    const review = async () => {
      const { default: GleapCaptureManager } = await import('./GleapCaptureManager');
      const manager = new GleapCaptureManager();
      const now = Date.now();
      manager.ui = ui();
      manager.session = {
        requestId: 'cr-1',
        kind: 'recording',
        options: { attachLogs: false },
        phase: 'preview',
        uploadedUrl: 'https://files.test/recording.webm',
        timelineEntries: await record(),
        lastProgressSent: 0,
        result: {
          blob: new Blob(['x'], { type: 'video/webm' }),
          type: 'video/webm',
          fileName: 'recording.webm',
          method: 'display',
          durationMs: 1000,
          startedAt: now - MINUTE,
          endedAt: now,
        },
      };
      return manager;
    };
    const sentTimeline = async () => {
      const isComplete = (xhr) => xhr.url.endsWith('/v3/shared/capture-requests/cr-1/complete');
      await vi.waitFor(() => expect(sentRequests.filter(isComplete)).toHaveLength(1));
      return typesOf(JSON.parse(sentRequests.find(isComplete).body).timeline);
    };

    it('goes out complete when nothing was withdrawn', async () => {
      Gleap.startNetworkLogger();
      const manager = await review();
      manager.sendRecording(manager.session);

      expect(await sentTimeline()).toEqual(ALL_TYPES);
    });

    it('goes out without the failed requests when the app stopped during the review', async () => {
      Gleap.startNetworkLogger();
      const manager = await review();
      Gleap.stopNetworkLogger();
      manager.sendRecording(manager.session);

      expect(await sentTimeline()).toEqual(WITHOUT_FAILURES);
    });

    it('goes out without the failed requests when the dashboard turns logging off during the upload', async () => {
      applyConfig({ enableNetworkLogs: true });
      const manager = await review();
      manager.sendRecording(manager.session);
      applyConfig({ enableNetworkLogs: false });

      expect(await sentTimeline()).toEqual(WITHOUT_FAILURES);
    });
  });
});
