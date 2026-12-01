import { describe, expect, it } from 'vitest';
import { GleapNetworkLogPolicy } from './GleapNetworkLogPolicy';

const allowed = (policy) => ({
  capture: policy.allowsCapture(),
  resources: policy.allowsResources(),
  attached: policy.allowsAttached(),
});

describe('GleapNetworkLogPolicy', () => {
  it('withholds Resource Timing entries until the dashboard setting is known', () => {
    const policy = new GleapNetworkLogPolicy();
    expect(allowed(policy)).toEqual({ capture: true, resources: false, attached: true });
    policy.setDashboardSetting(true);
    expect(allowed(policy)).toEqual({ capture: true, resources: true, attached: true });
  });

  it('allows only attached logs when the dashboard is off', () => {
    const policy = new GleapNetworkLogPolicy();
    policy.setDashboardSetting(false);
    expect(allowed(policy)).toEqual({ capture: false, resources: false, attached: true });
  });

  it('treats a missing setting as not turned off', () => {
    const policy = new GleapNetworkLogPolicy();
    policy.setDashboardSetting(undefined);
    expect(allowed(policy)).toEqual({ capture: true, resources: true, attached: true });
  });

  it('lets the app stop and start override the dashboard', () => {
    const policy = new GleapNetworkLogPolicy();
    policy.setDashboardSetting(true);
    policy.stopByApp();
    expect(allowed(policy)).toEqual({ capture: false, resources: false, attached: false });
    policy.setDashboardSetting(false);
    policy.startByApp(50);
    expect(allowed(policy)).toEqual({ capture: true, resources: true, attached: true });
  });

  it('cuts Resource Timing entries off at the start that ended a stop', () => {
    const policy = new GleapNetworkLogPolicy();
    policy.startByApp(10);
    expect(policy.resourcesSince).toBe(0);
    policy.stopByApp();
    policy.startByApp(50);
    policy.startByApp(90);
    expect(policy.resourcesSince).toBe(50);
  });
});
