/**
 * @vitest-environment jsdom
 */
import { describe, test, expect, vi, beforeEach } from 'vitest';
import GleapMetaDataManager from './GleapMetaDataManager';

// Normally injected by Webpack's DefinePlugin.
global.SDK_VERSION = '0.0.0-test';

describe('GleapMetaDataManager env data controls', () => {
  beforeEach(() => {
    GleapMetaDataManager.instance = undefined;
  });

  test('collects the full env data by default', () => {
    const metaData = GleapMetaDataManager.getInstance().getMetaData();

    expect(metaData.currentUrl).toBe(window.location.href);
    expect(metaData.userAgent).toBe(navigator.userAgent);
    expect(metaData.sdkType).toBe('javascript');
    expect(metaData.environment).toBe('prod');
  });

  test('ignored props are removed and everything else is kept', () => {
    GleapMetaDataManager.setEnvDataPropsToIgnore(['currentUrl', 'userAgent']);

    const metaData = GleapMetaDataManager.getInstance().getMetaData();

    expect(metaData).not.toHaveProperty('currentUrl');
    expect(metaData).not.toHaveProperty('userAgent');
    expect(metaData.sdkType).toBe('javascript');
    expect(metaData.browser).toBeDefined();
  });

  test('each call replaces the previous list, and an empty or invalid list resets it', () => {
    GleapMetaDataManager.setEnvDataPropsToIgnore(['currentUrl']);
    GleapMetaDataManager.setEnvDataPropsToIgnore(['language']);

    let metaData = GleapMetaDataManager.getInstance().getMetaData();
    expect(metaData).toHaveProperty('currentUrl');
    expect(metaData).not.toHaveProperty('language');

    GleapMetaDataManager.setEnvDataPropsToIgnore([]);
    expect(GleapMetaDataManager.getInstance().getMetaData()).toHaveProperty('language');

    GleapMetaDataManager.setEnvDataPropsToIgnore(['language']);
    GleapMetaDataManager.setEnvDataPropsToIgnore(null);
    expect(GleapMetaDataManager.getInstance().getMetaData()).toHaveProperty('language');
  });

  test('disabled env data is not gathered at all', () => {
    const instance = GleapMetaDataManager.getInstance();
    const collect = vi.spyOn(instance, 'collectMetaData');

    GleapMetaDataManager.setDisableEnvData(true);

    expect(instance.getMetaData()).toEqual({});
    expect(collect).not.toHaveBeenCalled();
  });

  test('env data can be enabled again, keeping the ignored props', () => {
    GleapMetaDataManager.setEnvDataPropsToIgnore(['currentUrl']);
    GleapMetaDataManager.setDisableEnvData(true);
    GleapMetaDataManager.setDisableEnvData(false);

    const metaData = GleapMetaDataManager.getInstance().getMetaData();

    expect(metaData).not.toHaveProperty('currentUrl');
    expect(metaData.sdkType).toBe('javascript');
  });

  test('ignores env data props case-insensitively including new telemetry signals', () => {
    GleapMetaDataManager.setEnvDataPropsToIgnore(['NETWORKSTATUS', 'TimeZone', 'colorscheme']);

    const metaData = GleapMetaDataManager.getInstance().getMetaData();

    expect(metaData).not.toHaveProperty('networkStatus');
    expect(metaData).not.toHaveProperty('timezone');
    expect(metaData).not.toHaveProperty('colorScheme');
    expect(metaData.sdkType).toBe('javascript');
  });

  test('redacts sensitive query and fragment params from currentUrl', () => {
    window.history.pushState({}, '', '/callback?access_token=secret123&tab=1#id_token=jwt456');

    const metaData = GleapMetaDataManager.getInstance().getMetaData();

    expect(metaData.currentUrl).toContain('access_token=[REDACTED]');
    expect(metaData.currentUrl).toContain('tab=1');
    expect(metaData.currentUrl).toContain('id_token=[REDACTED]');
    expect(metaData.currentUrl).not.toContain('secret123');
    expect(metaData.currentUrl).not.toContain('jwt456');

    window.history.pushState({}, '', '/');
  });

  test('resetSessionStart resets sessionDuration back to 0', () => {
    const instance = GleapMetaDataManager.getInstance();
    instance.sessionStart = new Date(Date.now() - 60000);
    expect(instance.getSessionDuration()).toBeGreaterThanOrEqual(59);

    instance.resetSessionStart();
    expect(instance.getSessionDuration()).toBeLessThanOrEqual(1);
  });
});
