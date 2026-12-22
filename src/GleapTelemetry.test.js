import { describe, it, expect, vi, afterEach } from 'vitest';
import { collectBrowserSignals, parseBrowserInfo, parseOsName } from './GleapTelemetry';

describe('parseBrowserInfo', () => {
  it.each([
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.2592.68',
      'Edge',
      '126.0.2592.68',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 OPR/112.0.0.0',
      'Opera',
      '112.0.0.0',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.108 Mobile/15E148 Safari/604.1',
      'Chrome',
      '126.0.6478.108',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/127.0 Mobile/15E148 Safari/605.1.15',
      'Firefox',
      '127.0',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      'Safari',
      '17.5',
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
      'Firefox',
      '128.0',
    ],
  ])('detects %s -> %s(%s)', (ua, browser, version) => {
    const info = parseBrowserInfo(ua);
    expect(info.browser).toBe(browser);
    expect(info.fullVersion).toBe(version);
    expect(info.browserName).toBe(`${browser}(${version})`);
  });
});

describe('parseOsName', () => {
  it('detects ChromeOS, iPadOS desktop UA, Android, iPhone, Windows, MacOS, and Linux', () => {
    expect(parseOsName({ userAgent: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/126.0.0.0' })).toBe('ChromeOS');
    expect(parseOsName({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 })).toBe('iPad');
    expect(parseOsName({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 })).toBe('MacOS');
    expect(parseOsName({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' })).toBe('Android');
    expect(parseOsName({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)' })).toBe('iPhone');
    expect(parseOsName({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).toBe('Windows');
    expect(parseOsName({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBe('Linux');
  });
});

describe('collectBrowserSignals', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('collects network, memory, CPU, timezone, visibility, and colorScheme when available', () => {
    vi.stubGlobal('navigator', {
      onLine: true,
      connection: { effectiveType: '4g', downlink: 10, rtt: 50, saveData: false },
      deviceMemory: 8,
      hardwareConcurrency: 12,
    });
    vi.stubGlobal('performance', {
      memory: { usedJSHeapSize: 42 * 1024 * 1024, jsHeapSizeLimit: 2048 * 1024 * 1024 },
    });
    vi.stubGlobal('document', { visibilityState: 'visible' });
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });

    const signals = collectBrowserSignals();
    expect(signals.networkStatus).toBe('4g');
    expect(signals.networkDownlink).toBe(10);
    expect(signals.networkRtt).toBe(50);
    expect(signals.networkSaveData).toBe(false);
    expect(signals.deviceMemory).toBe(8);
    expect(signals.cpuCores).toBe(12);
    expect(signals.jsHeapUsedMB).toBe(42);
    expect(signals.jsHeapLimitMB).toBe(2048);
    expect(signals.visibilityState).toBe('visible');
    expect(signals.colorScheme).toBe('dark');
    expect(typeof signals.timezone).toBe('string');
  });

  it('reports offline when navigator.onLine is false and is SSR-safe when browser globals are absent', () => {
    vi.stubGlobal('navigator', { onLine: false });
    vi.stubGlobal('window', undefined);
    vi.stubGlobal('document', undefined);
    vi.stubGlobal('performance', undefined);

    const signals = collectBrowserSignals();
    expect(signals.networkStatus).toBe('offline');
    expect(signals.colorScheme).toBeUndefined();
    expect(signals.visibilityState).toBeUndefined();
  });
});
