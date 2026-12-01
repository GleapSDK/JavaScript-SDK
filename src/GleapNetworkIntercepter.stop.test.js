/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Who decides whether network requests are logged: the app (Gleap.startNetworkLogger and
// Gleap.stopNetworkLogger) first, the dashboard (flowConfig.enableNetworkLogs) second, and a
// screenshot (setStopped) only pauses. Each test loads a fresh SDK; only the browser is faked.

const EARLY_FETCH = { name: 'https://app.test/early', initiatorType: 'fetch', startTime: 10, duration: 5 };
const EARLY_IMAGE = { name: 'https://app.test/logo.png', initiatorType: 'img', startTime: 20, duration: 5 };
const ATTACHED = { type: 'GET', url: 'https://app.test/attached' };

let Gleap;
let GleapNetworkIntercepter;
let GleapConfigManager;
let pageFetch;
let xhrPrototype;
let nativeXhrMethods;
let resources;

const createFakeXhr = () =>
  class FakeXhr extends EventTarget {
    static instances = [];
    constructor() {
      super();
      FakeXhr.instances.push(this);
    }
    readyState = 0;
    status = 0;
    statusText = '';
    responseType = '';
    responseText = '';
    open(method, url) {
      this.opened = [method, url];
      this.readyState = 1;
    }
    setRequestHeader() {}
    sendCount = 0;
    send(body) {
      this.sent = body;
      this.sendCount += 1;
    }
    getAllResponseHeaders() {
      return 'content-type: application/json\r\n';
    }
    respond(text, status = 200) {
      this.status = status;
      this.responseText = text;
      [2, 4].forEach((readyState) => {
        this.readyState = readyState;
        this.onreadystatechange?.();
        this.dispatchEvent(new Event('readystatechange'));
      });
      this.dispatchEvent(new Event('loadend'));
    }
  };

const loadSdk = async () => {
  vi.resetModules();
  const sdk = await import('./Gleap');
  Gleap = sdk.default;
  GleapNetworkIntercepter = sdk.GleapNetworkIntercepter;
  GleapConfigManager = sdk.GleapConfigManager;
};

beforeEach(async () => {
  pageFetch = vi.fn(() => Promise.resolve(new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } })));
  vi.stubGlobal('fetch', pageFetch);

  const FakeXhr = createFakeXhr();
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
  xhrPrototype = FakeXhr.prototype;
  nativeXhrMethods = { open: xhrPrototype.open, send: xhrPrototype.send, setRequestHeader: xhrPrototype.setRequestHeader };

  resources = [];
  const getEntriesByType = (type) => (type === 'resource' ? resources : []);
  if (typeof window.performance.getEntriesByType === 'function') {
    vi.spyOn(window.performance, 'getEntriesByType').mockImplementation(getEntriesByType);
  } else {
    vi.stubGlobal('performance', { now: () => 1000, timeOrigin: 1, getEntriesByType });
  }

  await loadSdk();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

// What the dashboard delivers. applyConfig swallows errors, so make sure it ran to its end.
const applyConfig = (flowConfig) => {
  const manager = GleapConfigManager.getInstance();
  const applied = vi.fn();
  manager.onConfigLoadedListener.push(applied);
  manager.applyConfig({ flowConfig });
  expect(applied).toHaveBeenCalledTimes(1);
};

// Runs the config manager as on a page load (or a language change): the cached config first, if
// there is one, then the server's answer.
const startConfig = async ({ cached } = {}) => {
  const { GleapSession, GleapTranslationManager } = await import('./Gleap');
  GleapSession.getInstance().sdkKey = 'PROJECT_ID';
  const language = GleapTranslationManager.getInstance().getActiveLanguage();
  const cacheKey = `gleap-widget-config-PROJECT_ID-${language}`;
  localStorage.removeItem(cacheKey);
  if (cached) {
    localStorage.setItem(cacheKey, JSON.stringify({ flowConfig: cached }));
  }
  const known = XMLHttpRequest.instances.length;
  const done = GleapConfigManager.getInstance().start();
  done.catch(() => {});
  const request = XMLHttpRequest.instances.slice(known).find((xhr) => xhr.opened[1].includes('/config/PROJECT_ID'));
  return {
    answer: (flowConfig) => request.respond(JSON.stringify({ flowConfig })),
    fail: () => {
      request.readyState = 4;
      request.onerror();
    },
    failWith: (status) => request.respond('', status),
  };
};

const resourceAt = (name, startTime) => ({ name: `https://app.test/${name}`, initiatorType: 'fetch', startTime, duration: 5 });

const loggedUrls = () =>
  GleapNetworkIntercepter.getInstance()
    .getRequests()
    .map((request) => request.url);

const pauseForScreenshot = () => GleapNetworkIntercepter.getInstance().setStopped(true);
const endScreenshotPause = () => GleapNetworkIntercepter.getInstance().setStopped(false);

const sendXhr = (url) => {
  const xhr = new XMLHttpRequest();
  xhr.open('POST', url);
  xhr.setRequestHeader('Content-Type', 'application/json');
  xhr.send('{"id":1}');
  return xhr;
};

// One finished request through each API.
const pageRequests = async (name) => {
  await window.fetch(`https://app.test/${name}/fetch`);
  sendXhr(`https://app.test/${name}/xhr`).respond('{}');
};
const urlsOf = (name) => [`https://app.test/${name}/fetch`, `https://app.test/${name}/xhr`];

const deferFetch = () => {
  let settle;
  pageFetch.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        settle = { resolve, reject };
      })
  );
  return { resolve: (response) => settle.resolve(response), reject: (error) => settle.reject(error) };
};

const expectPageNetworkUntouched = () => {
  expect(window.fetch).toBe(pageFetch);
  expect(xhrPrototype.open).toBe(nativeXhrMethods.open);
  expect(xhrPrototype.send).toBe(nativeXhrMethods.send);
  expect(xhrPrototype.setRequestHeader).toBe(nativeXhrMethods.setRequestHeader);
};

const expectPageNetworkWorks = async () => {
  const response = new Response('answer');
  const thisSeen = {};
  pageFetch.mockImplementationOnce(function () {
    thisSeen.value = this;
    return Promise.resolve(response);
  });
  const init = { method: 'POST', body: 'payload' };
  expect(await window.fetch('https://app.test/works', init)).toBe(response);
  expect(pageFetch).toHaveBeenLastCalledWith('https://app.test/works', init);
  expect(thisSeen.value).toBe(window);
  expect(await response.text()).toBe('answer');

  const failure = new TypeError('Failed to fetch');
  pageFetch.mockImplementationOnce(() => Promise.reject(failure));
  await expect(window.fetch('https://app.test/fails')).rejects.toBe(failure);

  const xhr = sendXhr('https://app.test/works-too');
  expect(xhr.opened).toEqual(['POST', 'https://app.test/works-too']);
  expect(xhr.sent).toBe('{"id":1}');
  xhr.respond('{"a":1}');
  expect(xhr.responseText).toBe('{"a":1}');
};

describe('Gleap.stopNetworkLogger before the logger started', () => {
  it('leaves fetch and XMLHttpRequest unwrapped when the dashboard later turns network logs on', async () => {
    Gleap.stopNetworkLogger();
    applyConfig({ enableNetworkLogs: true });

    expectPageNetworkUntouched();
    await pageRequests('after');
    expect(loggedUrls()).toEqual([]);
  });

  it('stays in force through Gleap.initialize and a cached and a server config', async () => {
    const { GleapSession } = await import('./Gleap');
    vi.spyOn(GleapSession.getInstance(), 'startSession').mockImplementation(() => {});

    Gleap.stopNetworkLogger();
    Gleap.initialize('PROJECT_ID');
    applyConfig({ enableNetworkLogs: true });
    applyConfig({ enableNetworkLogs: true, sendNetworkResources: true });

    expectPageNetworkUntouched();
    await pageRequests('after');
    expect(loggedUrls()).toEqual([]);
  });

  it('leaves out Resource Timing entries, also with sendNetworkResources', () => {
    resources = [EARLY_FETCH, EARLY_IMAGE];
    Gleap.stopNetworkLogger();
    applyConfig({ enableNetworkLogs: true, sendNetworkResources: true });

    expect(loggedUrls()).toEqual([]);
  });

  it('leaves out Resource Timing entries when the config has no enableNetworkLogs key', () => {
    resources = [EARLY_FETCH];
    Gleap.stopNetworkLogger();
    applyConfig({});

    expect(loggedUrls()).toEqual([]);
  });

  it('leaves out logs attached before the stop', () => {
    Gleap.attachNetworkLogs([ATTACHED]);
    Gleap.stopNetworkLogger();

    expect(loggedUrls()).toEqual([]);
  });

  it('leaves out logs attached after the stop', () => {
    Gleap.stopNetworkLogger();
    Gleap.attachNetworkLogs([ATTACHED]);

    expect(loggedUrls()).toEqual([]);
  });

  it('stays stopped when the dashboard turns network logs off and on again', async () => {
    Gleap.stopNetworkLogger();
    applyConfig({ enableNetworkLogs: false });
    applyConfig({ enableNetworkLogs: true });

    await pageRequests('after');
    expect(loggedUrls()).toEqual([]);
  });
});

describe('Gleap.stopNetworkLogger on a running logger', () => {
  it('deletes what was captured after an app start', async () => {
    Gleap.startNetworkLogger();
    await pageRequests('before');
    expect(loggedUrls()).toEqual(urlsOf('before'));

    Gleap.stopNetworkLogger();
    expect(loggedUrls()).toEqual([]);
  });

  it('deletes what was captured after a dashboard start, and a later config does not resume it', async () => {
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('before');
    expect(loggedUrls()).toEqual(urlsOf('before'));

    Gleap.stopNetworkLogger();
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('after');
    expect(loggedUrls()).toEqual([]);
  });

  it('keeps no captured data in memory', async () => {
    Gleap.startNetworkLogger();
    await pageRequests('before');
    Gleap.stopNetworkLogger();

    expect(Object.keys(GleapNetworkIntercepter.getInstance().requests)).toEqual([]);
  });

  it('deletes a fetch that finishes or fails after the stop', async () => {
    Gleap.startNetworkLogger();
    const first = deferFetch();
    const pendingFirst = window.fetch('https://app.test/in-flight');
    const second = deferFetch();
    const pendingSecond = window.fetch('https://app.test/in-flight-failing');

    Gleap.stopNetworkLogger();
    const response = new Response('late');
    first.resolve(response);
    const failure = new TypeError('Failed to fetch');
    second.reject(failure);

    expect(await pendingFirst).toBe(response);
    await expect(pendingSecond).rejects.toBe(failure);
    expect(loggedUrls()).toEqual([]);
  });

  it('deletes an XMLHttpRequest that finishes after the stop', () => {
    Gleap.startNetworkLogger();
    const xhr = sendXhr('https://app.test/in-flight');

    Gleap.stopNetworkLogger();
    xhr.respond('{"late":true}');

    expect(xhr.responseText).toBe('{"late":true}');
    expect(loggedUrls()).toEqual([]);
  });

  it('keeps fetch and XMLHttpRequest working and records nothing', async () => {
    Gleap.startNetworkLogger();
    Gleap.stopNetworkLogger();

    await expectPageNetworkWorks();
    expect(loggedUrls()).toEqual([]);
  });

  it('does not record an XMLHttpRequest that was opened before the stop and sent after it', () => {
    Gleap.startNetworkLogger();
    const xhr = new XMLHttpRequest();
    xhr.open('GET', 'https://app.test/opened-before');
    Gleap.stopNetworkLogger();
    xhr.send();
    xhr.respond('{}');

    expect(loggedUrls()).toEqual([]);
  });

  it('keeps a fetch wrapper the page installed on top of ours', async () => {
    Gleap.startNetworkLogger();
    const wrapped = window.fetch;
    const monitoring = vi.fn(function () {
      return wrapped.apply(this, arguments);
    });
    window.fetch = monitoring;

    Gleap.stopNetworkLogger();

    expect(window.fetch).toBe(monitoring);
    await expectPageNetworkWorks();
    expect(loggedUrls()).toEqual([]);
  });
});

describe('Gleap.startNetworkLogger after a stop', () => {
  it('records again, without the entries captured before the stop', async () => {
    Gleap.startNetworkLogger();
    await pageRequests('before');
    Gleap.stopNetworkLogger();
    await pageRequests('during');
    Gleap.startNetworkLogger();
    await pageRequests('after');

    expect(loggedUrls()).toEqual(urlsOf('after'));
  });

  it('starts a logger that was stopped before any config, with or without a config', async () => {
    Gleap.stopNetworkLogger();
    Gleap.startNetworkLogger();
    await pageRequests('first');
    expect(loggedUrls()).toEqual(urlsOf('first'));

    await loadSdk();
    Gleap.stopNetworkLogger();
    applyConfig({ enableNetworkLogs: true });
    Gleap.startNetworkLogger();
    await pageRequests('second');
    expect(loggedUrls()).toEqual(urlsOf('second'));
  });

  it('does not bring back a request that was in flight during the stop and finishes after the restart', async () => {
    Gleap.startNetworkLogger();
    const inFlight = deferFetch();
    const pending = window.fetch('https://app.test/in-flight');
    const xhr = sendXhr('https://app.test/in-flight-xhr');

    Gleap.stopNetworkLogger();
    Gleap.startNetworkLogger();
    inFlight.resolve(new Response('late'));
    await pending;
    xhr.respond('{}');

    expect(loggedUrls()).toEqual([]);
  });

  it('does not bring back logs attached before or during the stop, but takes new ones', () => {
    Gleap.attachNetworkLogs([{ type: 'GET', url: 'https://app.test/attached-before' }]);
    Gleap.stopNetworkLogger();
    Gleap.startNetworkLogger();
    expect(loggedUrls()).toEqual([]);

    Gleap.stopNetworkLogger();
    Gleap.attachNetworkLogs([{ type: 'GET', url: 'https://app.test/attached-during' }]);
    Gleap.startNetworkLogger();
    expect(loggedUrls()).toEqual([]);

    Gleap.attachNetworkLogs([ATTACHED]);
    expect(loggedUrls()).toEqual([ATTACHED.url]);
  });

  it('leaves out Resource Timing entries of requests sent before the restart', () => {
    Gleap.stopNetworkLogger();
    const stoppedUntil = window.performance.now();
    Gleap.startNetworkLogger();
    resources = [EARLY_FETCH, resourceAt('while-stopped', stoppedUntil - 1), resourceAt('after', window.performance.now() + 1000)];

    expect(loggedUrls()).toEqual(['https://app.test/after']);

    // Starting a running logger again hides nothing more.
    Gleap.startNetworkLogger();
    expect(loggedUrls()).toEqual(['https://app.test/after']);
  });

  it('wins over a config that turns network logs off', async () => {
    Gleap.startNetworkLogger();
    Gleap.stopNetworkLogger();
    Gleap.startNetworkLogger();
    applyConfig({ enableNetworkLogs: false });
    await pageRequests('after');

    expect(loggedUrls()).toEqual(urlsOf('after'));
  });

  it('ends with the app: a second stop stops again', async () => {
    Gleap.startNetworkLogger();
    Gleap.stopNetworkLogger();
    Gleap.startNetworkLogger();
    await pageRequests('restarted');
    Gleap.stopNetworkLogger();
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('after');

    expect(loggedUrls()).toEqual([]);
  });
});

describe('screenshot pauses', () => {
  it('do not resume a stopped logger', async () => {
    Gleap.startNetworkLogger();
    Gleap.stopNetworkLogger();
    pauseForScreenshot();
    endScreenshotPause();
    await pageRequests('after');

    expect(loggedUrls()).toEqual([]);
  });

  it('do not resume a logger the app stopped during the pause', async () => {
    Gleap.startNetworkLogger();
    pauseForScreenshot();
    Gleap.stopNetworkLogger();
    endScreenshotPause();
    await pageRequests('after');

    expect(loggedUrls()).toEqual([]);
  });

  it('do not resume a logger the dashboard turned off', async () => {
    applyConfig({ enableNetworkLogs: true });
    applyConfig({ enableNetworkLogs: false });
    pauseForScreenshot();
    endScreenshotPause();
    await pageRequests('after');

    expect(loggedUrls()).toEqual([]);
  });

  it('keep a logger that is restarted during the pause silent until the pause ends', async () => {
    Gleap.startNetworkLogger();
    Gleap.stopNetworkLogger();
    pauseForScreenshot();
    Gleap.startNetworkLogger();
    await pageRequests('paused');
    expect(loggedUrls()).toEqual([]);

    endScreenshotPause();
    await pageRequests('after');
    expect(loggedUrls()).toEqual(urlsOf('after'));
  });

  it('keep a logger the app starts for the first time during the pause silent until the pause ends', async () => {
    pauseForScreenshot();
    Gleap.startNetworkLogger();
    await pageRequests('paused');
    expect(loggedUrls()).toEqual([]);

    endScreenshotPause();
    await pageRequests('after');
    expect(loggedUrls()).toEqual(urlsOf('after'));
  });

  it('keep a logger the dashboard starts during the pause silent until the pause ends', async () => {
    pauseForScreenshot();
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('paused');
    expect(loggedUrls()).toEqual([]);

    endScreenshotPause();
    await pageRequests('after');
    expect(loggedUrls()).toEqual(urlsOf('after'));
  });

  describe('of a real screenshot render', () => {
    // Renders until cancelled: the pause starts with the call and ends when the promise settles.
    const startRender = async () => {
      const { renderDom } = await import('./GleapCaptureScreenshot');
      let active = true;
      const rendering = renderDom({ privacyOptions: {}, maskSelectors: [], isActive: () => active });
      const settled = rendering.then(
        () => {},
        () => {}
      );
      return {
        cancel: () => {
          active = false;
          return settled;
        },
      };
    };

    it('do not resume a logger that was stopped before or during the render', async () => {
      Gleap.startNetworkLogger();
      Gleap.stopNetworkLogger();
      await (await startRender()).cancel();
      await pageRequests('after-first');
      expect(loggedUrls()).toEqual([]);

      Gleap.startNetworkLogger();
      const render = await startRender();
      Gleap.stopNetworkLogger();
      await render.cancel();
      await pageRequests('after-second');
      expect(loggedUrls()).toEqual([]);
    });

    it('end for a logger that was restarted during the render', async () => {
      Gleap.startNetworkLogger();
      Gleap.stopNetworkLogger();
      const render = await startRender();
      Gleap.startNetworkLogger();
      // No await before the cancel, so the render is still running.
      sendXhr('https://app.test/paused').respond('{}');
      expect(loggedUrls()).toEqual([]);

      await render.cancel();
      await pageRequests('after');
      expect(loggedUrls()).toEqual(urlsOf('after'));
    });
  });
});

describe('a config with enableNetworkLogs false', () => {
  it('stops a logger the cached config started and drops what it captured', async () => {
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('before');
    expect(loggedUrls()).toEqual(urlsOf('before'));

    applyConfig({ enableNetworkLogs: false });
    expect(loggedUrls()).toEqual([]);

    await pageRequests('after');
    expect(loggedUrls()).toEqual([]);
    await expectPageNetworkWorks();
  });

  it('drops a request that is still in flight', async () => {
    applyConfig({ enableNetworkLogs: true });
    const inFlight = deferFetch();
    const pending = window.fetch('https://app.test/in-flight');
    const xhr = sendXhr('https://app.test/in-flight-xhr');

    applyConfig({ enableNetworkLogs: false });
    inFlight.resolve(new Response('late'));
    await pending;
    xhr.respond('{}');

    expect(loggedUrls()).toEqual([]);
  });

  it('leaves out Resource Timing entries', () => {
    resources = [EARLY_FETCH];
    applyConfig({ enableNetworkLogs: false });

    expect(loggedUrls()).toEqual([]);
  });

  it('leaves out Resource Timing entries with sendNetworkResources, also after a config with true', () => {
    resources = [EARLY_FETCH, EARLY_IMAGE];
    applyConfig({ enableNetworkLogs: true, sendNetworkResources: true });
    expect(loggedUrls()).toEqual([EARLY_FETCH.name, EARLY_IMAGE.name]);

    applyConfig({ enableNetworkLogs: false, sendNetworkResources: true });
    expect(loggedUrls()).toEqual([]);
  });

  it('does not wrap fetch or XMLHttpRequest', () => {
    applyConfig({ enableNetworkLogs: false });

    expectPageNetworkUntouched();
  });

  it('is undone by a later config with true, without the dropped entries', async () => {
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('before');
    applyConfig({ enableNetworkLogs: false });
    await pageRequests('during');
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('after');

    expect(loggedUrls()).toEqual(urlsOf('after'));
  });

  it('still sends logs from Gleap.attachNetworkLogs, attached before or after it', () => {
    Gleap.attachNetworkLogs([ATTACHED]);
    applyConfig({ enableNetworkLogs: false });
    expect(loggedUrls()).toEqual([ATTACHED.url]);

    Gleap.attachNetworkLogs([{ type: 'GET', url: 'https://app.test/attached-later' }]);
    expect(loggedUrls()).toEqual(['https://app.test/attached-later']);
  });
});

describe('Gleap.startNetworkLogger against a config with enableNetworkLogs false', () => {
  it('keeps recording when it was called before the config', async () => {
    resources = [EARLY_FETCH];
    Gleap.startNetworkLogger();
    await pageRequests('before');
    applyConfig({ enableNetworkLogs: false });
    await pageRequests('after');

    expect(loggedUrls()).toEqual([...urlsOf('before'), ...urlsOf('after'), EARLY_FETCH.name]);
  });

  it('records when it was called after the config, without the earlier Resource Timing entries', async () => {
    applyConfig({ enableNetworkLogs: false });
    const offUntil = window.performance.now();
    Gleap.startNetworkLogger();
    resources = [EARLY_FETCH, resourceAt('while-off', offUntil - 1), resourceAt('later', window.performance.now() + 1000)];
    await pageRequests('after');

    expect(loggedUrls()).toEqual([...urlsOf('after'), 'https://app.test/later']);
  });

  it('keeps recording when a config with true started the logger first', async () => {
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('before');
    Gleap.startNetworkLogger();
    applyConfig({ enableNetworkLogs: false });
    await pageRequests('after');

    expect(loggedUrls()).toEqual([...urlsOf('before'), ...urlsOf('after')]);
  });

  it('records again when a config turned the logger off before', async () => {
    applyConfig({ enableNetworkLogs: true });
    applyConfig({ enableNetworkLogs: false });
    Gleap.startNetworkLogger();
    applyConfig({ enableNetworkLogs: false });
    await pageRequests('after');

    expect(loggedUrls()).toEqual(urlsOf('after'));
  });
});

describe.each([
  ['without enableNetworkLogs', {}],
  ['with enableNetworkLogs null', { enableNetworkLogs: null }],
])('a config %s counts as off', (label, unset) => {
  it('does not start the logger and leaves out Resource Timing entries', async () => {
    resources = [EARLY_FETCH, EARLY_IMAGE];
    applyConfig({ ...unset, sendNetworkResources: true });
    await pageRequests('after');

    expectPageNetworkUntouched();
    expect(loggedUrls()).toEqual([]);
  });

  it('still sends logs from Gleap.attachNetworkLogs', () => {
    resources = [EARLY_FETCH];
    Gleap.attachNetworkLogs([ATTACHED]);
    applyConfig(unset);

    expect(loggedUrls()).toEqual([ATTACHED.url]);
  });

  it('stops a running logger and drops what it captured', async () => {
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('before');
    applyConfig(unset);
    await pageRequests('after');
    expect(loggedUrls()).toEqual([]);
    expectPageNetworkUntouched();

    applyConfig({ enableNetworkLogs: true });
    expect(loggedUrls()).toEqual([]);
  });

  it('changes nothing when the app called Gleap.startNetworkLogger', async () => {
    resources = [EARLY_FETCH];
    Gleap.startNetworkLogger();
    await pageRequests('before');
    applyConfig(unset);
    await pageRequests('after');

    expect(loggedUrls()).toEqual([...urlsOf('before'), ...urlsOf('after'), EARLY_FETCH.name]);
  });
});

describe('before any config was applied', () => {
  it('leaves out Resource Timing entries', () => {
    resources = [EARLY_FETCH];

    expect(loggedUrls()).toEqual([]);
  });

  it('sends Resource Timing entries once the app called Gleap.startNetworkLogger', () => {
    resources = [EARLY_FETCH];
    Gleap.startNetworkLogger();

    expect(loggedUrls()).toEqual([EARLY_FETCH.name]);
  });

  it('still sends logs from Gleap.attachNetworkLogs', () => {
    resources = [EARLY_FETCH];
    Gleap.attachNetworkLogs([ATTACHED]);

    expect(loggedUrls()).toEqual([ATTACHED.url]);
  });
});

describe('a config with enableNetworkLogs true', () => {
  it('sends captured and Resource Timing entries', async () => {
    resources = [EARLY_FETCH, EARLY_IMAGE];
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('after');

    expect(loggedUrls()).toEqual([...urlsOf('after'), EARLY_FETCH.name]);
  });

  it('sends every resource with sendNetworkResources', () => {
    resources = [EARLY_FETCH, EARLY_IMAGE];
    applyConfig({ enableNetworkLogs: true, sendNetworkResources: true });

    expect(loggedUrls()).toEqual([EARLY_FETCH.name, EARLY_IMAGE.name]);
  });
});

describe('Resource Timing entries after a config with enableNetworkLogs false', () => {
  it('stay out when they started before a later config with true', () => {
    applyConfig({ enableNetworkLogs: true });
    applyConfig({ enableNetworkLogs: false });
    const offUntil = window.performance.now();
    applyConfig({ enableNetworkLogs: true });
    resources = [EARLY_FETCH, resourceAt('while-off', offUntil - 1), resourceAt('later', window.performance.now() + 1000)];

    expect(loggedUrls()).toEqual(['https://app.test/later']);
  });

  it('stay out when they started before Gleap.startNetworkLogger', () => {
    applyConfig({ enableNetworkLogs: true });
    applyConfig({ enableNetworkLogs: false });
    const offUntil = window.performance.now();
    Gleap.startNetworkLogger();
    resources = [EARLY_FETCH, resourceAt('while-off', offUntil - 1), resourceAt('later', window.performance.now() + 1000)];

    expect(loggedUrls()).toEqual(['https://app.test/later']);
  });

  it('are cut off once: applying the same config again hides nothing more', () => {
    applyConfig({ enableNetworkLogs: false });
    applyConfig({ enableNetworkLogs: true });
    resources = [EARLY_FETCH, resourceAt('running', window.performance.now())];
    vi.spyOn(window.performance, 'now').mockReturnValue(window.performance.now() + 60000);
    applyConfig({ enableNetworkLogs: true });
    Gleap.startNetworkLogger();

    expect(loggedUrls()).toEqual(['https://app.test/running']);
  });

  it('are all sent when the app had started the logger, so nothing was deleted', () => {
    resources = [EARLY_FETCH];
    Gleap.startNetworkLogger();
    applyConfig({ enableNetworkLogs: false });
    applyConfig({ enableNetworkLogs: true });

    expect(loggedUrls()).toEqual([EARLY_FETCH.name]);
  });
});

describe('a cached config with network logs off', () => {
  const captureThenCachedOff = async () => {
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('before');
    expect(loggedUrls()).toEqual(urlsOf('before'));
    return startConfig({ cached: { enableNetworkLogs: false } });
  };

  it('sends and records nothing until the server answers', async () => {
    await captureThenCachedOff();
    resources = [EARLY_FETCH];
    await pageRequests('waiting');

    expect(loggedUrls()).toEqual([]);
  });

  it('gives the earlier entries back and records on when the server says on', async () => {
    const server = await captureThenCachedOff();
    await pageRequests('waiting');
    server.answer({ enableNetworkLogs: true });
    await pageRequests('after');

    expect(loggedUrls()).toEqual([...urlsOf('before'), ...urlsOf('after')]);
  });

  it('keeps the Resource Timing entries for a server that says on', async () => {
    resources = [EARLY_FETCH];
    const server = await startConfig({ cached: { enableNetworkLogs: false } });
    expect(loggedUrls()).toEqual([]);
    server.answer({ enableNetworkLogs: true });

    expect(loggedUrls()).toEqual([EARLY_FETCH.name]);
  });

  it('keeps the Resource Timing entries for Gleap.startNetworkLogger', async () => {
    resources = [EARLY_FETCH];
    await startConfig({ cached: { enableNetworkLogs: false } });
    Gleap.startNetworkLogger();

    expect(loggedUrls()).toEqual([EARLY_FETCH.name]);
  });

  it('loses the earlier entries when the server says off', async () => {
    const server = await captureThenCachedOff();
    server.answer({ enableNetworkLogs: false });
    expect(loggedUrls()).toEqual([]);

    applyConfig({ enableNetworkLogs: true });
    expect(loggedUrls()).toEqual([]);
  });

  it('loses the earlier entries when the server config has no enableNetworkLogs', async () => {
    const server = await captureThenCachedOff();
    server.answer({});
    applyConfig({ enableNetworkLogs: true });

    expect(loggedUrls()).toEqual([]);
  });

  it('loses the earlier entries when a config with off is applied directly', async () => {
    await captureThenCachedOff();
    applyConfig({ enableNetworkLogs: false });
    applyConfig({ enableNetworkLogs: true });

    expect(loggedUrls()).toEqual([]);
  });

  it('sends nothing when the server request fails', async () => {
    const offline = await captureThenCachedOff();
    resources = [EARLY_FETCH];
    offline.fail();
    await pageRequests('after');
    expect(loggedUrls()).toEqual([]);

    const broken = await startConfig({ cached: { enableNetworkLogs: false } });
    broken.failWith(500);
    await pageRequests('after-second');
    expect(loggedUrls()).toEqual([]);
  });

  it('counts as off without the key too', async () => {
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('before');
    const server = await startConfig({ cached: {} });
    expect(loggedUrls()).toEqual([]);
    server.answer({ enableNetworkLogs: true });

    expect(loggedUrls()).toEqual(urlsOf('before'));
  });

  it('still sends logs from Gleap.attachNetworkLogs', async () => {
    Gleap.attachNetworkLogs([ATTACHED]);
    await startConfig({ cached: { enableNetworkLogs: false } });

    expect(loggedUrls()).toEqual([ATTACHED.url]);
  });

  it('changes nothing when the app called Gleap.startNetworkLogger', async () => {
    Gleap.startNetworkLogger();
    await pageRequests('before');
    await startConfig({ cached: { enableNetworkLogs: false } });
    await pageRequests('after');

    expect(loggedUrls()).toEqual([...urlsOf('before'), ...urlsOf('after')]);
  });

  it('does not bring back what the app deleted with Gleap.stopNetworkLogger', async () => {
    const server = await captureThenCachedOff();
    Gleap.stopNetworkLogger();
    server.answer({ enableNetworkLogs: true });
    expect(loggedUrls()).toEqual([]);

    Gleap.startNetworkLogger();
    expect(loggedUrls()).toEqual([]);
  });
});

describe('a page load without a cached config', () => {
  it('sends nothing but attached logs when the server request fails', async () => {
    resources = [EARLY_FETCH];
    Gleap.attachNetworkLogs([ATTACHED]);
    const server = await startConfig();
    server.fail();

    expect(loggedUrls()).toEqual([ATTACHED.url]);
  });
});

// The two ways to end logging, and to begin it again.
const STOPS = [
  ['the app', () => Gleap.startNetworkLogger(), () => Gleap.stopNetworkLogger()],
  ['the dashboard', () => applyConfig({ enableNetworkLogs: true }), () => applyConfig({ enableNetworkLogs: false })],
];
const XHR_METHODS = ['open', 'send', 'setRequestHeader'];

// A wrapper the page (say, its monitoring) puts on top of what is installed now.
const wrapFetchByPage = () => {
  const below = window.fetch;
  const wrapper = vi.fn(function () {
    return below.apply(this, arguments);
  });
  window.fetch = wrapper;
  return wrapper;
};
const wrapXhrByPage = (method) => {
  const below = xhrPrototype[method];
  const wrapper = vi.fn(function () {
    return below.apply(this, arguments);
  });
  xhrPrototype[method] = wrapper;
  return wrapper;
};

const countResponseTextReads = (xhr, text) => {
  let reads = 0;
  Object.defineProperty(xhr, 'responseText', {
    configurable: true,
    get: () => {
      reads += 1;
      return text;
    },
    set: () => {},
  });
  return () => reads;
};

const expectEachRecordedOnce = async () => {
  pageFetch.mockClear();
  await pageRequests('once');
  const [xhr] = XMLHttpRequest.instances.slice(-1);

  expect(pageFetch).toHaveBeenCalledTimes(1);
  expect([xhr.sent, xhr.sendCount]).toEqual(['{"id":1}', 1]);
  expect(loggedUrls()).toEqual(urlsOf('once'));
  const [, xhrLog] = GleapNetworkIntercepter.getInstance().getRequests();
  expect(xhrLog.request.headers).toEqual({ 'Content-Type': 'application/json' });
  expect(xhrLog.response.status).toBe(200);
};

describe.each(STOPS)('wrapped fetch and XMLHttpRequest when %s stops logging', (who, start, stop) => {
  it('are the original functions again', () => {
    start();
    expect(window.fetch).not.toBe(pageFetch);
    XHR_METHODS.forEach((method) => expect(xhrPrototype[method]).not.toBe(nativeXhrMethods[method]));

    stop();
    expectPageNetworkUntouched();
    stop();
    expectPageNetworkUntouched();
  });

  it('are wrapped again by a restart, and restored by the next stop', async () => {
    start();
    stop();
    start();
    expect(window.fetch).not.toBe(pageFetch);
    await expectEachRecordedOnce();

    stop();
    expectPageNetworkUntouched();
  });

  it('keep a fetch wrapper the page put on top, also through a restart', async () => {
    start();
    const monitoring = wrapFetchByPage();
    stop();
    expect(window.fetch).toBe(monitoring);
    XHR_METHODS.forEach((method) => expect(xhrPrototype[method]).toBe(nativeXhrMethods[method]));
    await pageRequests('stopped');
    expect(monitoring).toHaveBeenCalledTimes(1);
    expect(loggedUrls()).toEqual([]);

    start();
    expect(window.fetch).toBe(monitoring);
    await expectEachRecordedOnce();
  });

  it.each(XHR_METHODS)('keep only the page wrapper around XMLHttpRequest %s and record once after a restart', async (wrapped) => {
    start();
    const monitoring = wrapXhrByPage(wrapped);
    stop();
    expect(window.fetch).toBe(pageFetch);
    XHR_METHODS.forEach((method) =>
      expect(xhrPrototype[method]).toBe(method === wrapped ? monitoring : nativeXhrMethods[method])
    );
    sendXhr('https://app.test/stopped').respond('{}');
    expect(monitoring).toHaveBeenCalledTimes(1);
    expect(loggedUrls()).toEqual([]);

    start();
    expect(xhrPrototype[wrapped]).toBe(monitoring);
    await expectEachRecordedOnce();

    stop();
    start();
    await expectEachRecordedOnce();
  });

  it('record once when the page wrapped everything', async () => {
    start();
    wrapFetchByPage();
    XHR_METHODS.forEach(wrapXhrByPage);
    stop();
    start();

    await expectEachRecordedOnce();
  });

  it('record once when the page takes its wrapper off again, and are then restored', async () => {
    start();
    const ours = window.fetch;
    const oursSend = xhrPrototype.send;
    wrapFetchByPage();
    wrapXhrByPage('send');
    stop();
    window.fetch = ours;
    xhrPrototype.send = oursSend;
    await pageRequests('stopped');
    expect(loggedUrls()).toEqual([]);

    start();
    await expectEachRecordedOnce();
    stop();
    expectPageNetworkUntouched();
  });

  it('keep and wrap a wrapper the page installed while logging was stopped', async () => {
    start();
    stop();
    const monitoring = wrapFetchByPage();
    const monitoringSend = wrapXhrByPage('send');
    start();
    await expectEachRecordedOnce();
    expect(monitoring).toHaveBeenCalledTimes(1);
    expect(monitoringSend).toHaveBeenCalledTimes(1);

    stop();
    expect(window.fetch).toBe(monitoring);
    expect(xhrPrototype.send).toBe(monitoringSend);
    expect(xhrPrototype.open).toBe(nativeXhrMethods.open);
  });

  it('that the page locked stay without an error, the others are restored', async () => {
    start();
    const locked = window.fetch;
    const lockedOpen = xhrPrototype.open;
    Object.defineProperty(window, 'fetch', { value: locked, writable: false, configurable: true });
    Object.defineProperty(xhrPrototype, 'open', { value: lockedOpen, writable: false });

    expect(stop).not.toThrow();
    expect(window.fetch).toBe(locked);
    expect(xhrPrototype.open).toBe(lockedOpen);
    expect(xhrPrototype.send).toBe(nativeXhrMethods.send);
    expect(xhrPrototype.setRequestHeader).toBe(nativeXhrMethods.setRequestHeader);
    await expectPageNetworkWorks();
    expect(loggedUrls()).toEqual([]);

    expect(start).not.toThrow();
    await expectEachRecordedOnce();
  });

  it('stay wrapped during a screenshot pause', async () => {
    start();
    const installed = [window.fetch, ...XHR_METHODS.map((method) => xhrPrototype[method])];
    const current = () => [window.fetch, ...XHR_METHODS.map((method) => xhrPrototype[method])];
    pauseForScreenshot();
    expect(current()).toEqual(installed);
    endScreenshotPause();
    expect(current()).toEqual(installed);
    await expectEachRecordedOnce();
  });

  it('are restored by a stop during a screenshot pause', () => {
    start();
    pauseForScreenshot();
    stop();
    expectPageNetworkUntouched();

    endScreenshotPause();
    expectPageNetworkUntouched();
  });

  it('do not read the response of a fetch that resolves after the stop', async () => {
    start();
    const inFlight = deferFetch();
    const pending = window.fetch('https://app.test/in-flight');
    stop();
    const response = new Response('{"late":true}', { headers: { 'content-type': 'application/json' } });
    const clone = vi.spyOn(response, 'clone');
    inFlight.resolve(response);

    expect(await pending).toBe(response);
    expect(clone).not.toHaveBeenCalled();
    expect(response.bodyUsed).toBe(false);
    expect(await response.text()).toBe('{"late":true}');
  });

  it('do not read the response of a fetch that was in flight at the stop and resolves after a restart', async () => {
    start();
    const inFlight = deferFetch();
    const pending = window.fetch('https://app.test/in-flight');
    stop();
    start();
    const response = new Response('{"late":true}', { headers: { 'content-type': 'application/json' } });
    const clone = vi.spyOn(response, 'clone');
    inFlight.resolve(response);

    expect(await pending).toBe(response);
    expect(clone).not.toHaveBeenCalled();
    expect(await response.text()).toBe('{"late":true}');
    expect(loggedUrls()).toEqual([]);
  });

  it.each([
    ['stopped', () => {}],
    ['restarted', start],
  ])('do not read the response of an XMLHttpRequest in flight at the stop (%s when it ends)', (label, afterStop) => {
    start();
    const xhr = sendXhr('https://app.test/in-flight');
    const reads = countResponseTextReads(xhr, '{"late":true}');
    stop();
    afterStop();
    xhr.respond('{"late":true}');

    expect(reads()).toBe(0);
    expect(xhr.responseText).toBe('{"late":true}');
    expect(loggedUrls()).toEqual([]);
  });

  it('read a copy of the response while logging runs', async () => {
    start();
    const response = new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } });
    const clone = vi.spyOn(response, 'clone');
    pageFetch.mockImplementationOnce(() => Promise.resolve(response));
    await window.fetch('https://app.test/running');
    const xhr = sendXhr('https://app.test/running-xhr');
    const reads = countResponseTextReads(xhr, '{}');
    xhr.respond('{}');

    expect(clone).toHaveBeenCalledTimes(1);
    expect(reads()).toBeGreaterThan(0);
    expect(await response.text()).toBe('{"ok":true}');
  });
});

describe('a cached config with network logs off, while the server has not answered', () => {
  const jsonResponse = (text) => new Response(text, { status: 201, headers: { 'content-type': 'application/json' } });
  const holdWithRequestsInFlight = async () => {
    applyConfig({ enableNetworkLogs: true });
    const inFlight = deferFetch();
    const pending = window.fetch('https://app.test/in-flight/fetch');
    const xhr = sendXhr('https://app.test/in-flight/xhr');
    const server = await startConfig({ cached: { enableNetworkLogs: false } });
    return { inFlight, pending, xhr, server };
  };
  const finish = async ({ inFlight, pending, xhr }) => {
    inFlight.resolve(jsonResponse('{"from":"fetch"}'));
    await pending;
    xhr.respond('{"from":"xhr"}');
  };
  const expectComplete = () =>
    vi.waitFor(() => {
      const [fetchLog, xhrLog] = GleapNetworkIntercepter.getInstance().getRequests();
      expect([fetchLog.url, xhrLog.url]).toEqual(urlsOf('in-flight'));
      expect(fetchLog.response).toMatchObject({ status: 201, responseText: '{"from":"fetch"}' });
      expect(xhrLog.response).toMatchObject({ status: 200, responseText: '{"from":"xhr"}' });
      expect([fetchLog.success, xhrLog.success]).toEqual([true, true]);
    });

  it('lets requests in flight finish: their entries are complete once the server says on', async () => {
    const held = await holdWithRequestsInFlight();
    await finish(held);
    expect(loggedUrls()).toEqual([]);

    held.server.answer({ enableNetworkLogs: true });
    await expectComplete();
  });

  it('lets requests in flight finish after the server said on', async () => {
    const held = await holdWithRequestsInFlight();
    held.server.answer({ enableNetworkLogs: true });
    await finish(held);

    await expectComplete();
  });

  it('logs a failure of a request in flight', async () => {
    const { inFlight, pending, server } = await holdWithRequestsInFlight();
    const failure = new TypeError('Failed to fetch');
    inFlight.reject(failure);
    await expect(pending).rejects.toBe(failure);
    server.answer({ enableNetworkLogs: true });

    const [fetchLog] = GleapNetworkIntercepter.getInstance().getRequests();
    expect(fetchLog).toMatchObject({ success: false, response: { errorText: 'TypeError: Failed to fetch' } });
  });

  it('does not record a request sent meanwhile, also when it ends after the server said on', async () => {
    applyConfig({ enableNetworkLogs: true });
    const opened = new XMLHttpRequest();
    opened.open('GET', 'https://app.test/opened-before');
    const server = await startConfig({ cached: { enableNetworkLogs: false } });
    opened.send();
    const inFlight = deferFetch();
    const pending = window.fetch('https://app.test/meanwhile');
    const xhr = sendXhr('https://app.test/meanwhile-xhr');
    server.answer({ enableNetworkLogs: true });
    inFlight.resolve(jsonResponse('{}'));
    await pending;
    xhr.respond('{}');
    opened.respond('{}');

    expect(loggedUrls()).toEqual([]);
  });

  it('leaves the wrappers installed, and they only forward', async () => {
    applyConfig({ enableNetworkLogs: true });
    const installed = [window.fetch, ...XHR_METHODS.map((method) => xhrPrototype[method])];
    const current = () => [window.fetch, ...XHR_METHODS.map((method) => xhrPrototype[method])];
    const server = await startConfig({ cached: { enableNetworkLogs: false } });
    current().forEach((method, index) => expect(method).toBe(installed[index]));
    await expectPageNetworkWorks();
    expect(loggedUrls()).toEqual([]);

    server.answer({ enableNetworkLogs: true });
    current().forEach((method, index) => expect(method).toBe(installed[index]));
    await expectEachRecordedOnce();
  });

  it('wraps nothing when the logger was not running', async () => {
    await startConfig({ cached: { enableNetworkLogs: false } });

    expectPageNetworkUntouched();
  });

  it.each([
    ['off', { enableNetworkLogs: false }],
    ['nothing about it', {}],
  ])('restores the wrappers and deletes for good when the server says %s', async (label, off) => {
    const held = await holdWithRequestsInFlight();
    held.server.answer(off);
    expectPageNetworkUntouched();

    const response = jsonResponse('{"late":true}');
    const clone = vi.spyOn(response, 'clone');
    const reads = countResponseTextReads(held.xhr, '{"late":true}');
    held.inFlight.resolve(response);
    await held.pending;
    held.xhr.respond('{"late":true}');
    expect(clone).not.toHaveBeenCalled();
    expect(reads()).toBe(0);

    applyConfig({ enableNetworkLogs: true });
    expect(loggedUrls()).toEqual([]);
  });
});

describe('Gleap.destroy', () => {
  const wasStartedByApp = async () => {
    Gleap.startNetworkLogger();
    await pageRequests('before');
  };
  const wasStartedByDashboard = async () => {
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('before');
  };

  it.each([
    ['the app', () => wasStartedByApp()],
    ['the dashboard', () => wasStartedByDashboard()],
  ])('restores fetch and XMLHttpRequest and records nothing after %s started the logger', async (who, start) => {
    await start();
    Gleap.destroy();
    expectPageNetworkUntouched();
    await pageRequests('destroyed');
    Gleap.destroy();

    expectPageNetworkUntouched();
    urlsOf('destroyed').forEach((url) => expect(loggedUrls()).not.toContain(url));
  });

  it('keeps a fetch wrapper the page put on top', async () => {
    await wasStartedByDashboard();
    const monitoring = wrapFetchByPage();
    Gleap.destroy();
    await pageRequests('destroyed');

    expect(window.fetch).toBe(monitoring);
    expect(monitoring).toHaveBeenCalledTimes(1);
    expect(loggedUrls()).toEqual([]);
  });

  it('holds back captured and Resource Timing entries', async () => {
    resources = [EARLY_FETCH];
    await wasStartedByDashboard();
    expect(loggedUrls()).toEqual([...urlsOf('before'), EARLY_FETCH.name]);
    Gleap.destroy();

    expect(loggedUrls()).toEqual([]);
  });

  it('does not hold them back when the app started the logger', async () => {
    resources = [EARLY_FETCH];
    await wasStartedByApp();
    Gleap.destroy();

    expect(loggedUrls()).toEqual([...urlsOf('before'), EARLY_FETCH.name]);
  });

  it('is followed by the held entries and new ones when the next config says on', async () => {
    await wasStartedByDashboard();
    Gleap.destroy();
    await pageRequests('destroyed');
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('after');

    expect(loggedUrls()).toEqual([...urlsOf('before'), ...urlsOf('after')]);
  });

  it('is followed by the held entries when the next cached config says off and its server on', async () => {
    await wasStartedByDashboard();
    Gleap.destroy();
    const server = await startConfig({ cached: { enableNetworkLogs: false } });
    expect(loggedUrls()).toEqual([]);
    server.answer({ enableNetworkLogs: true });

    expect(loggedUrls()).toEqual(urlsOf('before'));
  });

  it.each([
    ['off', { enableNetworkLogs: false }],
    ['nothing about it', {}],
  ])('is followed by nothing when the next config says %s', async (label, off) => {
    await wasStartedByDashboard();
    Gleap.destroy();
    applyConfig(off);
    expectPageNetworkUntouched();
    applyConfig({ enableNetworkLogs: true });

    expect(loggedUrls()).toEqual([]);
  });

  it('does not end a stop by the app', async () => {
    Gleap.startNetworkLogger();
    Gleap.stopNetworkLogger();
    Gleap.destroy();
    applyConfig({ enableNetworkLogs: true });
    await pageRequests('after');

    expectPageNetworkUntouched();
    expect(loggedUrls()).toEqual([]);
  });

  it('is followed by nothing when the app stops before the next config', async () => {
    await wasStartedByDashboard();
    Gleap.destroy();
    Gleap.stopNetworkLogger();
    Gleap.startNetworkLogger();
    applyConfig({ enableNetworkLogs: true });

    expect(loggedUrls()).toEqual([]);
  });

  it.each([
    ['on', { enableNetworkLogs: true }],
    ['off', { enableNetworkLogs: false }],
    ['nothing about it', {}],
  ])('is followed by a restart after an app start when the next config says %s', async (label, config) => {
    await wasStartedByApp();
    Gleap.destroy();
    applyConfig(config);
    await pageRequests('after');

    expect(loggedUrls()).toEqual([...urlsOf('before'), ...urlsOf('after')]);
  });

  it('is followed by a restart after an app start when the next cached config says off', async () => {
    await wasStartedByApp();
    Gleap.destroy();
    await startConfig({ cached: { enableNetworkLogs: false } });
    await pageRequests('after');

    expect(loggedUrls()).toEqual([...urlsOf('before'), ...urlsOf('after')]);
  });

  it('is followed by a restart when the app calls Gleap.startNetworkLogger', async () => {
    Gleap.startNetworkLogger();
    Gleap.destroy();
    Gleap.startNetworkLogger();

    await expectEachRecordedOnce();
  });

  it('does not start or wrap anything on a page without a running logger', () => {
    Gleap.destroy();

    expectPageNetworkUntouched();
  });
});

describe.each(STOPS)('a wrapper of ours that a stop by %s removed', (who, start, stop) => {
  // A library that saved a method while ours was installed, and calls what it saved.
  const callsSaved = (saved) =>
    function () {
      return saved.apply(this, arguments);
    };

  it('does not record a fetch again when a library puts it back below a restart', async () => {
    start();
    const saved = window.fetch;
    stop();
    window.fetch = callsSaved(saved);
    start();

    await expectEachRecordedOnce();
  });

  it.each(XHR_METHODS)('does not record or append twice when a library puts XMLHttpRequest %s back below a restart', async (method) => {
    start();
    const saved = xhrPrototype[method];
    stop();
    xhrPrototype[method] = callsSaved(saved);
    start();

    await expectEachRecordedOnce();
  });

  it('does not record or append twice when a library puts everything back, also after a second round', async () => {
    const putBack = () => {
      const savedFetch = window.fetch;
      const savedMethods = XHR_METHODS.map((method) => xhrPrototype[method]);
      stop();
      window.fetch = callsSaved(savedFetch);
      XHR_METHODS.forEach((method, index) => {
        xhrPrototype[method] = callsSaved(savedMethods[index]);
      });
      start();
    };
    start();
    putBack();
    await expectEachRecordedOnce();
    putBack();
    await expectEachRecordedOnce();
  });

  it.each([
    ['open', (xhr, saved) => saved.call(xhr, 'GET', 'https://app.test/mixed'), (xhr) => xhr.send()],
    ['send', (xhr) => xhr.open('GET', 'https://app.test/mixed'), (xhr, saved) => saved.call(xhr)],
  ])('only forwards when a saved XMLHttpRequest %s is used with the new wrappers', (method, open, send) => {
    start();
    const saved = xhrPrototype[method];
    stop();
    start();
    const xhr = new XMLHttpRequest();
    open(xhr, saved);
    send(xhr, saved);
    xhr.respond('{}');

    expect(xhr.opened).toEqual(['GET', 'https://app.test/mixed']);
    expect(xhr.sendCount).toBe(1);
    expect(loggedUrls()).toEqual([]);
  });

  it('only forwards when it is called directly after a restart', async () => {
    start();
    const saved = window.fetch;
    const [savedOpen, savedSend, savedSetHeader] = XHR_METHODS.map((method) => xhrPrototype[method]);
    stop();
    start();

    const response = new Response('answer');
    pageFetch.mockImplementationOnce(() => Promise.resolve(response));
    expect(await saved.call(window, 'https://app.test/saved')).toBe(response);
    const xhr = new XMLHttpRequest();
    savedOpen.call(xhr, 'GET', 'https://app.test/saved-xhr');
    savedSetHeader.call(xhr, 'Accept', '*/*');
    savedSend.call(xhr);
    xhr.respond('{}');

    expect(xhr.opened).toEqual(['GET', 'https://app.test/saved-xhr']);
    expect(xhr.sendCount).toBe(1);
    expect(loggedUrls()).toEqual([]);
  });
});

describe('a config with enableNetworkLogs false after an app start', () => {
  it('leaves fetch and XMLHttpRequest wrapped', () => {
    Gleap.startNetworkLogger();
    const wrapped = window.fetch;
    const wrappedSend = xhrPrototype.send;
    applyConfig({ enableNetworkLogs: false });

    expect(window.fetch).toBe(wrapped);
    expect(xhrPrototype.send).toBe(wrappedSend);
  });
});

describe('on the host page', () => {
  it('does not wrap fetch again when the start is repeated', () => {
    Gleap.startNetworkLogger();
    const wrapped = window.fetch;
    expect(wrapped).not.toBe(pageFetch);
    Gleap.startNetworkLogger();
    applyConfig({ enableNetworkLogs: true });

    expect(window.fetch).toBe(wrapped);
  });

  it('records and sends each request once after repeated starts and stops', async () => {
    Gleap.stopNetworkLogger();
    Gleap.stopNetworkLogger();
    for (let i = 0; i < 3; i++) {
      Gleap.startNetworkLogger();
      Gleap.startNetworkLogger();
      Gleap.stopNetworkLogger();
      Gleap.stopNetworkLogger();
    }
    Gleap.startNetworkLogger();
    await pageRequests('after');

    expect(pageFetch).toHaveBeenCalledTimes(1);
    expect(loggedUrls()).toEqual(urlsOf('after'));
  });

  it('records each request once after a restart below a wrapper the page installed', async () => {
    Gleap.startNetworkLogger();
    const wrapped = window.fetch;
    window.fetch = function () {
      return wrapped.apply(this, arguments);
    };
    Gleap.stopNetworkLogger();
    Gleap.startNetworkLogger();
    await pageRequests('after');

    expect(pageFetch).toHaveBeenCalledTimes(1);
    expect(loggedUrls()).toEqual(urlsOf('after'));
  });

  it('does not throw where fetch and XMLHttpRequest do not exist', () => {
    vi.stubGlobal('fetch', undefined);
    vi.stubGlobal('XMLHttpRequest', undefined);

    expect(() => {
      Gleap.stopNetworkLogger();
      Gleap.startNetworkLogger();
      Gleap.stopNetworkLogger();
    }).not.toThrow();
  });

  it('does not throw where the page locked fetch and XMLHttpRequest', async () => {
    Object.freeze(xhrPrototype);
    Object.defineProperty(window, 'fetch', { value: pageFetch, writable: false, configurable: true });

    expect(() => {
      Gleap.startNetworkLogger();
      Gleap.stopNetworkLogger();
      Gleap.startNetworkLogger();
    }).not.toThrow();
    await expectPageNetworkWorks();
  });

  it('does not throw when the page locked fetch while the logger was running', () => {
    Gleap.startNetworkLogger();
    Object.freeze(xhrPrototype);
    Object.defineProperty(window, 'fetch', { value: window.fetch, writable: false, configurable: true });

    expect(() => {
      Gleap.stopNetworkLogger();
      Gleap.startNetworkLogger();
      Gleap.stopNetworkLogger();
    }).not.toThrow();
  });

  it('adds no global', () => {
    const before = Object.getOwnPropertyNames(window);
    Gleap.stopNetworkLogger();
    Gleap.startNetworkLogger();
    Gleap.stopNetworkLogger();

    expect(Object.getOwnPropertyNames(window).filter((name) => !before.includes(name))).toEqual([]);
  });
});
