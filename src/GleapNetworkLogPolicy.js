const DASHBOARD_SETTING = Object.freeze({ UNKNOWN: 'unknown', UNSET: 'unset', ON: 'on', OFF: 'off' });

/**
 * Decides which network data may be logged and sent. The app's start or stop wins over the
 * dashboard setting.
 */
export class GleapNetworkLogPolicy {
  startedByApp = false;
  stoppedByApp = false;
  dashboardSetting = DASHBOARD_SETTING.UNKNOWN;
  // The browser keeps the Resource Timing entries of requests sent while the app had logging
  // stopped; the ones before this performance.now() must not come back after a restart.
  resourcesSince = 0;

  /**
   * @param {number} time performance.now() of the call
   */
  startByApp(time) {
    if (this.stoppedByApp) {
      this.resourcesSince = time;
    }
    this.stoppedByApp = false;
    this.startedByApp = true;
  }

  stopByApp() {
    this.stoppedByApp = true;
    this.startedByApp = false;
  }

  /**
   * @param {boolean} [enabled] the project's setting; undefined when the project has none
   */
  setDashboardSetting(enabled) {
    if (enabled === undefined || enabled === null) {
      this.dashboardSetting = DASHBOARD_SETTING.UNSET;
      return;
    }
    this.dashboardSetting = enabled ? DASHBOARD_SETTING.ON : DASHBOARD_SETTING.OFF;
  }

  /**
   * @returns {boolean} whether logs the app attached itself may be sent
   */
  allowsAttached() {
    return !this.stoppedByApp;
  }

  /**
   * @returns {boolean} whether requests may be recorded
   */
  allowsCapture() {
    return !this.stoppedByApp && (this.startedByApp || this.dashboardSetting !== DASHBOARD_SETTING.OFF);
  }

  /**
   * @returns {boolean} whether the browser's Resource Timing entries may be sent
   */
  allowsResources() {
    return this.allowsCapture() && (this.startedByApp || this.dashboardSetting !== DASHBOARD_SETTING.UNKNOWN);
  }
}
