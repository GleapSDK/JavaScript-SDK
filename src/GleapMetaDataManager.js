import { isMobile } from './GleapHelper';
import { redactUrl } from './GleapNetworkLogSanitizer';
import { collectBrowserSignals, parseBrowserInfo, parseOsName } from './GleapTelemetry';

export default class GleapMetaDataManager {
  sessionStart = new Date();
  appBuildNumber = '';
  appVersionCode = '';
  environment = 'prod';
  envDataPropsToIgnore = [];
  envDataDisabled = false;

  // GleapMetaDataManager singleton
  static instance;
  static getInstance() {
    if (!this.instance) {
      this.instance = new GleapMetaDataManager();
    }
    return this.instance;
  }

  /**
   * Sets the app version code.
   * @param {string} appVersionCode
   */
  static setAppVersionCode(appVersionCode) {
    this.getInstance().appVersionCode = appVersionCode;
  }

  /**
   * Sets the app version code.
   * @param {string} appBuildNumber
   */
  static setAppBuildNumber(appBuildNumber) {
    this.getInstance().appBuildNumber = appBuildNumber;
  }

  /**
   * Sets the env data keys that are removed before a ticket is sent.
   * @param {string[]} propsToIgnore
   */
  static setEnvDataPropsToIgnore(propsToIgnore) {
    this.getInstance().envDataPropsToIgnore = Array.isArray(propsToIgnore) ? propsToIgnore.slice() : [];
  }

  /**
   * Disables (or re-enables) the env data collection.
   * @param {boolean} disableEnvData
   */
  static setDisableEnvData(disableEnvData) {
    this.getInstance().envDataDisabled = !!disableEnvData;
  }

  resetSessionStart() {
    this.sessionStart = new Date();
  }

  getSessionDuration() {
    const now = new Date();
    return Math.round((now.getTime() - this.sessionStart.getTime()) / 1000);
  }

  getMetaData() {
    // Disabled env data is never gathered, rather than gathered and dropped.
    if (this.envDataDisabled) {
      return {};
    }

    var metaData = this.collectMetaData();
    if (this.envDataPropsToIgnore.length > 0) {
      const ignored = new Set(
        this.envDataPropsToIgnore.filter((prop) => typeof prop === 'string').map((prop) => prop.toLowerCase())
      );
      const keys = Object.keys(metaData);
      for (var i = 0; i < keys.length; i++) {
        if (ignored.has(keys[i].toLowerCase())) {
          delete metaData[keys[i]];
        }
      }
    }

    return metaData;
  }

  collectMetaData() {
    const hasWindow = typeof window !== 'undefined' && !!window;
    const hasNavigator = typeof navigator !== 'undefined' && !!navigator;
    const userAgent = hasNavigator && typeof navigator.userAgent === 'string' ? navigator.userAgent : '';
    const { browser, browserName } = parseBrowserInfo(userAgent);
    const systemName = parseOsName({
      userAgent,
      platform: hasNavigator ? navigator.platform : '',
      maxTouchPoints: hasNavigator ? navigator.maxTouchPoints : 0,
    });
    const rawHref = hasWindow && window.location && typeof window.location.href === 'string' ? window.location.href : '';

    return {
      browserName,
      userAgent,
      browser,
      systemName,
      buildVersionNumber: this.appBuildNumber,
      releaseVersionNumber: this.appVersionCode,
      sessionDuration: this.getSessionDuration(),
      devicePixelRatio: hasWindow ? window.devicePixelRatio : undefined,
      screenWidth: hasWindow && window.screen ? window.screen.width : undefined,
      screenHeight: hasWindow && window.screen ? window.screen.height : undefined,
      innerWidth: hasWindow ? window.innerWidth : undefined,
      innerHeight: hasWindow ? window.innerHeight : undefined,
      currentUrl: redactUrl(rawHref),
      language: hasNavigator ? navigator.language : undefined,
      mobile: hasWindow && hasNavigator ? isMobile() : false,
      sdkVersion: SDK_VERSION,
      sdkType: 'javascript',
      environment: this.environment,
      ...collectBrowserSignals(),
    };
  }
}
