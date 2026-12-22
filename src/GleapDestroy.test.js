/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Gleap.destroy leaves the page as it was, and Gleap.initialize works again after it.

let Gleap;
let sdk;
let listening;

// Every listener that is on window or document right now, by event name.
const trackListeners = (target) => {
  const { addEventListener, removeEventListener } = target;
  vi.spyOn(target, 'addEventListener').mockImplementation(function (type, listener, options) {
    listening.push({ target, type, listener });
    return addEventListener.call(target, type, listener, options);
  });
  vi.spyOn(target, 'removeEventListener').mockImplementation(function (type, listener, options) {
    const index = listening.findIndex((entry) => entry.target === target && entry.type === type && entry.listener === listener);
    if (index !== -1) {
      listening.splice(index, 1);
    }
    return removeEventListener.call(target, type, listener, options);
  });
};

// jsdom's selector engine listens for these two itself.
const JSDOM_LISTENERS = ['mouseover', 'mouseout'];

const eventNames = () =>
  listening
    .map((entry) => entry.type)
    .filter((type) => !JSDOM_LISTENERS.includes(type))
    .sort();

const initialize = () => {
  Gleap.initialize('PROJECT_ID');
  sdk.GleapFrameManager.getInstance();
  sdk.GleapProductTours.getInstance();
  sdk.GleapBannerManager.getInstance();
  sdk.GleapModalManager.getInstance();
  sdk.GleapAiChatbarManager.getInstance();
};

beforeEach(async () => {
  vi.useFakeTimers();
  listening = [];
  vi.stubGlobal(
    'XMLHttpRequest',
    class {
      open() {}
      setRequestHeader() {}
      send() {}
    }
  );
  trackListeners(window);
  trackListeners(document);
  vi.resetModules();
  sdk = await import('./Gleap');
  Gleap = sdk.default;
});

afterEach(() => {
  Gleap.destroy();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Gleap.destroy', () => {
  it('takes every listener and console wrapper off the page and stops its timers', () => {
    const consoleLog = console.log;
    initialize();
    expect(eventNames()).toContain('message');
    expect(console.log).not.toBe(consoleLog);

    Gleap.destroy();

    expect(eventNames()).toEqual([]);
    expect(console.log).toBe(consoleLog);
    vi.advanceTimersByTime(0); // jsdom's own storage events
    expect(vi.getTimerCount()).toBe(0);
  });

  it('finishes when one part of it fails', () => {
    initialize();
    vi.spyOn(sdk.GleapReplayRecorder.getInstance(), 'stop').mockImplementationOnce(() => {
      throw new Error('failed');
    });

    Gleap.destroy();

    expect(eventNames()).toEqual([]);
    expect(Gleap.instance).toBeNull();
  });

  it('listens for the same events again after the next initialize', () => {
    initialize();
    const before = eventNames();

    Gleap.destroy();
    initialize();

    expect(eventNames()).toEqual(before);
  });

  it('takes the notification cards off the page, and the next initialize can show them again', () => {
    const container = () => document.querySelectorAll('.gleap-notification-container').length;
    sdk.GleapConfigManager.getInstance().flowConfig = { feedbackButtonPosition: 'BOTTOM_RIGHT' };
    initialize();
    sdk.GleapNotificationManager.getInstance().injectNotificationUI();
    expect(container()).toBe(1);

    Gleap.destroy();
    expect(container()).toBe(0);

    initialize();
    sdk.GleapNotificationManager.getInstance().injectNotificationUI();
    expect(container()).toBe(1);
  });

  it('takes a running copilot tour off the page at once, without a timer', async () => {
    const { default: GleapCopilotTours } = await import('./GleapCopilotTours');
    initialize();
    const tour = GleapCopilotTours.getInstance();
    tour.productTourId = 'tour';
    tour._pointerContainer = document.body.appendChild(document.createElement('div'));

    Gleap.destroy();

    expect(document.querySelectorAll('body > div')).toHaveLength(0);
    expect(document.body.className).not.toContain('fade-out');
    vi.advanceTimersByTime(0); // jsdom's own storage events
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is followed by the same listeners after the next initialize, each once', () => {
    initialize();
    const before = eventNames();
    Gleap.destroy();
    initialize();
    expect(eventNames()).toEqual(before);

    Gleap.destroy();
    expect(eventNames()).toEqual([]);
  });

  it('keeps the urls the app set', () => {
    Gleap.setFrameUrl('https://messenger.example.com');
    Gleap.setBannerUrl('https://banner.example.com');
    initialize();
    Gleap.destroy();
    initialize();

    expect(sdk.GleapFrameManager.getInstance().frameUrl).toBe('https://messenger.example.com');
    expect(sdk.GleapBannerManager.getInstance().bannerUrl).toBe('https://banner.example.com');
  });

  it('keeps the console log and goes on after the next initialize', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    initialize();
    console.info('before');
    Gleap.destroy();
    console.info('between');
    initialize();
    console.info('after');

    const logs = sdk.GleapConsoleLogManager.getInstance().getLogs();
    expect(logs.filter((entry) => entry.priority === 'INFO').map((entry) => entry.log)).toEqual(['before', 'after']);
  });

  it.each([
    ['stays', false],
    ['is taken off again', true],
  ])('logs every line once when the wrapper another tool put over ours %s', (_, removed) => {
    const original = vi.fn();
    vi.spyOn(console, 'info').mockImplementation(original);
    initialize();
    const ours = console.info;
    console.info = (...args) => ours(...args);
    Gleap.destroy();
    console.info('between');
    if (removed) {
      console.info = ours;
    }
    initialize();
    console.info('after');

    const logs = sdk.GleapConsoleLogManager.getInstance().getLogs();
    expect(logs.filter((entry) => entry.priority === 'INFO').map((entry) => entry.log)).toEqual(['after']);
    expect(original).toHaveBeenCalledTimes(2);
  });

  it('leaves the console log off when the app disabled it', () => {
    initialize();
    Gleap.disableConsoleLogOverwrite();
    Gleap.destroy();
    const consoleLog = console.log;
    initialize();
    expect(console.log).toBe(consoleLog);
  });
});
