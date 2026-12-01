import { afterEach, describe, expect, it, vi } from 'vitest';
import { readResourceLogs } from './GleapResourceTiming';

const resources = [
  { name: 'https://app.test/a', initiatorType: 'fetch', startTime: 10, duration: 5.4 },
  { name: 'https://app.test/b', initiatorType: 'xmlhttprequest', startTime: 30, duration: 5 },
  { name: 'https://app.test/c.png', initiatorType: 'img', startTime: 40, duration: 5 },
];
const read = (options) => readResourceLogs({ includeAll: false, since: 0, isExcluded: () => false, ...options });
const urls = (logs) => logs.map((log) => log.url);

describe('readResourceLogs', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stubPerformance = () =>
    vi.stubGlobal('window', { performance: { timeOrigin: 1000, now: () => 50, getEntriesByType: () => resources } });

  it('reads fetch and XMLHttpRequest entries with their timing only', () => {
    stubPerformance();
    expect(read()[0]).toEqual({
      type: 'RESOURCE',
      date: new Date(1010).toISOString(),
      url: 'https://app.test/a',
      duration: 5,
      initiatorType: 'fetch',
    });
    expect(urls(read())).toEqual(['https://app.test/a', 'https://app.test/b']);
  });

  it('reads every resource on request, without excluded and earlier ones', () => {
    stubPerformance();
    const isExcluded = (resource) => resource.name.endsWith('/b');
    expect(urls(read({ includeAll: true, since: 20, isExcluded }))).toEqual(['https://app.test/c.png']);
  });

  it('is empty without a window', () => {
    expect(read()).toEqual([]);
  });
});
