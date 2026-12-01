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
    send(body) {
      this.sent = body;
    }
    getAllResponseHeaders() {
      return 'content-type: application/json\r\n';
    }
    respond(text) {
      this.status = 200;
      this.responseText = text;
      [2, 4].forEach((readyState) => {
        this.readyState = readyState;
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
    const sentAt = (name, startTime) => ({ name: `https://app.test/${name}`, initiatorType: 'fetch', startTime, duration: 5 });
    const stoppedUntil = window.performance.now();
    Gleap.startNetworkLogger();
    resources = [EARLY_FETCH, sentAt('while-stopped', stoppedUntil - 1), sentAt('after', window.performance.now() + 1000)];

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

  it('records when it was called after the config', async () => {
    resources = [EARLY_FETCH];
    applyConfig({ enableNetworkLogs: false });
    Gleap.startNetworkLogger();
    await pageRequests('after');

    expect(loggedUrls()).toEqual([...urlsOf('after'), EARLY_FETCH.name]);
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

describe('a config without enableNetworkLogs', () => {
  it('does not start the logger and sends Resource Timing entries', async () => {
    resources = [EARLY_FETCH, EARLY_IMAGE];
    applyConfig({});
    await pageRequests('after');

    expectPageNetworkUntouched();
    expect(loggedUrls()).toEqual([EARLY_FETCH.name]);
  });

  it('sends every resource with sendNetworkResources', () => {
    resources = [EARLY_FETCH, EARLY_IMAGE];
    applyConfig({ sendNetworkResources: true });

    expect(loggedUrls()).toEqual([EARLY_FETCH.name, EARLY_IMAGE.name]);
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
