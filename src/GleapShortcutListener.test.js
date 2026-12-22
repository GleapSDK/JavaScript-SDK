/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Gleap, { GleapConfigManager, GleapShortcutListener } from './Gleap';

const applyDashboardSetting = (enableShortcuts) => {
  GleapConfigManager.getInstance().applyConfig({ flowConfig: { enableShortcuts } });
};

const reportsOpenedByShortcut = () => {
  const open = vi.spyOn(Gleap, 'startFeedbackFlowWithOptions').mockImplementation(() => {});
  document.dispatchEvent(new KeyboardEvent('keyup', { key: 'u', ctrlKey: true }));
  const calls = open.mock.calls.length;
  open.mockRestore();
  return calls;
};

describe('Gleap.enableShortcuts and the dashboard setting', () => {
  beforeEach(() => {
    GleapShortcutListener.instance = undefined;
  });

  afterEach(() => {
    GleapShortcutListener.getInstance().stop();
  });

  it.each([
    ['nothing', undefined, true, 1],
    ['nothing', undefined, false, 0],
    ['on', true, false, 1],
    ['off', false, true, 0],
  ])('page: %s (%s), dashboard: %s, opens %i report', (_, page, dashboard, reports) => {
    if (page !== undefined) {
      Gleap.enableShortcuts(page);
    }
    applyDashboardSetting(dashboard);
    // The cached config is applied first, then the server's.
    applyDashboardSetting(dashboard);
    expect(reportsOpenedByShortcut()).toBe(reports);
  });

  it('follows the page when it changes its mind after the config arrived', () => {
    applyDashboardSetting(true);
    Gleap.enableShortcuts(false);
    expect(reportsOpenedByShortcut()).toBe(0);
    Gleap.enableShortcuts(true);
    expect(reportsOpenedByShortcut()).toBe(1);
  });

  it('is off after destroy, and what the page set counts again with the next config', () => {
    Gleap.enableShortcuts(true);
    Gleap.destroy();
    expect(reportsOpenedByShortcut()).toBe(0);
    applyDashboardSetting(false);
    expect(reportsOpenedByShortcut()).toBe(1);
  });
});
