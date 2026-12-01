const APP_CHOICE = Object.freeze({ NONE: 'none', START: 'start', STOP: 'stop' });
const DASHBOARD_SETTING = Object.freeze({ UNKNOWN: 'unknown', ON: 'on', OFF: 'off' });

/**
 * Decides which network data may be logged and sent. The app's start or stop wins over the
 * dashboard setting.
 */
export class GleapNetworkLogPolicy {
  appChoice = APP_CHOICE.NONE;
  dashboardSetting = DASHBOARD_SETTING.UNKNOWN;
  // Logs that were read before one of these went up may no longer be sent (withoutWithdrawnLogs).
  appStops = 0;
  dashboardStops = 0;
  // The browser keeps the Resource Timing entries of requests whose logs were deleted; the ones
  // before this performance.now() must not come back when logging is allowed again.
  resourcesSince = 0;
  isCutOffPending = false;

  /**
   * @param {number} time performance.now() of the call
   */
  startByApp(time) {
    this.appChoice = APP_CHOICE.START;
    this.cutOffResources(time);
  }

  stopByApp() {
    this.appChoice = APP_CHOICE.STOP;
    this.appStops += 1;
    this.isCutOffPending = true;
  }

  /**
   * @param {object} setting
   * @param {boolean} [setting.enabled] missing counts as off, as the dashboard shows it
   * @param {boolean} setting.isCached not from the server yet: an off only holds logs back
   * @param {number} setting.time performance.now() of the call
   */
  setDashboardSetting({ enabled, isCached, time }) {
    this.dashboardSetting = enabled ? DASHBOARD_SETTING.ON : DASHBOARD_SETTING.OFF;
    if (this.allowsCapture()) {
      this.cutOffResources(time);
      return;
    }
    if (!isCached) {
      this.dashboardStops += 1;
      this.isCutOffPending = true;
    }
  }

  cutOffResources(time) {
    if (this.isCutOffPending) {
      this.resourcesSince = time;
      this.isCutOffPending = false;
    }
  }

  /**
   * @returns {boolean} whether logs the app attached itself may be sent
   */
  allowsAttached() {
    return this.appChoice !== APP_CHOICE.STOP;
  }

  /**
   * @returns {boolean} whether requests may be recorded and sent
   */
  allowsCapture() {
    return this.allowsAttached() && (this.appChoice === APP_CHOICE.START || this.dashboardSetting !== DASHBOARD_SETTING.OFF);
  }

  /**
   * @returns {boolean} whether the browser's Resource Timing entries may be sent
   */
  allowsResources() {
    return this.allowsCapture() && (this.appChoice === APP_CHOICE.START || this.dashboardSetting === DASHBOARD_SETTING.ON);
  }
}

const snapshots = new WeakMap();

/**
 * Remembers under which policy logs were read, for withoutWithdrawnLogs.
 * @param {object} snapshot
 * @param {Array} snapshot.logs
 * @param {GleapNetworkLogPolicy} snapshot.policy
 * @param {function(): Array} snapshot.readAttached the attached logs among them
 * @returns {Array} the logs
 */
export const rememberNetworkLogs = ({ logs, policy, readAttached }) => {
  snapshots.set(logs, { policy, readAttached, appStops: policy.appStops, dashboardStops: policy.dashboardStops });
  return logs;
};

/**
 * Makes logs derived from remembered ones (a selection, a summary) follow their withdrawal.
 * @param {object} link
 * @param {Array} link.from
 * @param {Array} link.to
 * @param {function(Array): Array} link.select derives logs the same way from the attached ones
 * @returns {Array} the derived logs
 */
export const linkNetworkLogs = ({ from, to, select }) => {
  const snapshot = snapshots.get(from);
  if (snapshot) {
    snapshots.set(to, { ...snapshot, readAttached: () => select(snapshot.readAttached()) });
  }
  return to;
};

/**
 * Whether logging was stopped, or is held back, since the logs were read.
 * @param {Array} logs
 * @returns {boolean}
 */
export const areNetworkLogsWithdrawn = (logs) => {
  const snapshot = snapshots.get(logs);
  if (!snapshot) {
    return false;
  }
  const { policy, appStops, dashboardStops } = snapshot;
  return policy.appStops !== appStops || policy.dashboardStops !== dashboardStops || !policy.allowsCapture();
};

/**
 * What may still be sent of logs read earlier: nothing after an app stop, only the attached logs
 * after the dashboard turned logging off.
 * @param {Array} logs
 * @returns {Array}
 */
export const withoutWithdrawnLogs = (logs) => {
  if (!areNetworkLogsWithdrawn(logs)) {
    return logs;
  }
  const snapshot = snapshots.get(logs);
  return snapshot.policy.appStops !== snapshot.appStops ? [] : snapshot.readAttached();
};
