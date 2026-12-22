/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { isGleapLocalStorageDisabled, setGleapLocalStorageDisabled } from './GleapStoragePolicy';
import { clearGleapCache, loadFromGleapCache, saveToGleapCache } from './GleapHelper';

describe('GleapStoragePolicy', () => {
  beforeEach(() => {
    localStorage.clear();
    setGleapLocalStorageDisabled(false);
  });

  afterEach(() => {
    setGleapLocalStorageDisabled(false);
  });

  it('stops cache reads and writes when localStorage is disabled, and still removes what is there', () => {
    saveToGleapCache('sample', { ok: true });
    expect(loadFromGleapCache('sample')).toEqual({ ok: true });

    setGleapLocalStorageDisabled(true);
    expect(isGleapLocalStorageDisabled()).toBe(true);
    expect(loadFromGleapCache('sample')).toBeNull();

    saveToGleapCache('another', { secret: 1 });
    expect(localStorage.getItem('gleap-widget-another')).toBeNull();

    clearGleapCache('sample');
    expect(localStorage.getItem('gleap-widget-sample')).toBeNull();
  });

  it('does not throw when localStorage.removeItem fails in saveToGleapCache(key, null)', () => {
    const original = Storage.prototype.removeItem;
    Storage.prototype.removeItem = () => {
      throw new Error('QuotaExceededError');
    };
    try {
      expect(() => saveToGleapCache('failing', null)).not.toThrow();
    } finally {
      Storage.prototype.removeItem = original;
    }
  });
});
