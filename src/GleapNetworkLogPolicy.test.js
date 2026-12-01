import { describe, expect, it } from 'vitest';
import { GleapNetworkLogPolicy } from './GleapNetworkLogPolicy';

const allowed = (policy) => ({
  capture: policy.allowsCapture(),
  resources: policy.allowsResources(),
  attached: policy.allowsAttached(),
});
const ALL = { capture: true, resources: true, attached: true };
const ONLY_ATTACHED = { capture: false, resources: false, attached: true };
const NONE = { capture: false, resources: false, attached: false };

const server = (policy, enabled, time) => policy.setDashboardSetting({ enabled, isCached: false, time });
const cached = (policy, enabled, time) => policy.setDashboardSetting({ enabled, isCached: true, time });

describe('GleapNetworkLogPolicy', () => {
  it('withholds Resource Timing entries until the dashboard setting is known', () => {
    const policy = new GleapNetworkLogPolicy();
    expect(policy.allowsResources()).toBe(false);
    expect(policy.allowsAttached()).toBe(true);
    server(policy, true, 10);
    expect(allowed(policy)).toEqual(ALL);
  });

  it.each([false, undefined, null])('allows only attached logs when the dashboard says %s', (enabled) => {
    const policy = new GleapNetworkLogPolicy();
    server(policy, enabled, 10);
    expect(allowed(policy)).toEqual(ONLY_ATTACHED);
  });

  it.each([false, undefined, null])('allows only attached logs when the cached config says %s', (enabled) => {
    const policy = new GleapNetworkLogPolicy();
    cached(policy, enabled, 10);
    expect(allowed(policy)).toEqual(ONLY_ATTACHED);
  });

  it('allows everything when the cached config says on, until the server says off', () => {
    const policy = new GleapNetworkLogPolicy();
    cached(policy, true, 10);
    expect(allowed(policy)).toEqual(ALL);
    server(policy, false, 20);
    expect(allowed(policy)).toEqual(ONLY_ATTACHED);
  });

  it('lets the app stop and start override the dashboard', () => {
    const policy = new GleapNetworkLogPolicy();
    server(policy, true, 10);
    policy.stopByApp();
    expect(allowed(policy)).toEqual(NONE);
    server(policy, true, 20);
    expect(allowed(policy)).toEqual(NONE);
    server(policy, false, 30);
    policy.startByApp(50);
    expect(allowed(policy)).toEqual(ALL);
    server(policy, false, 60);
    cached(policy, false, 70);
    expect(allowed(policy)).toEqual(ALL);
  });
});

describe('GleapNetworkLogPolicy.resourcesSince', () => {
  it('is 0 when nothing was ever withdrawn', () => {
    const policy = new GleapNetworkLogPolicy();
    expect(policy.resourcesSince).toBe(0);
    policy.startByApp(10);
    server(policy, true, 20);
    expect(policy.resourcesSince).toBe(0);
  });

  it('is the start that ended an app stop, and repeated starts do not move it', () => {
    const policy = new GleapNetworkLogPolicy();
    policy.startByApp(10);
    policy.stopByApp();
    policy.startByApp(50);
    policy.startByApp(90);
    expect(policy.resourcesSince).toBe(50);
    policy.stopByApp();
    policy.startByApp(120);
    expect(policy.resourcesSince).toBe(120);
  });

  it('does not move to a config that cannot end an app stop', () => {
    const policy = new GleapNetworkLogPolicy();
    policy.stopByApp();
    server(policy, true, 30);
    policy.startByApp(50);
    expect(policy.resourcesSince).toBe(50);
  });

  it('is the config that turned logging on after a confirmed off, and is not moved by the next one', () => {
    const policy = new GleapNetworkLogPolicy();
    server(policy, true, 10);
    server(policy, false, 20);
    server(policy, false, 30);
    server(policy, true, 40);
    server(policy, true, 60);
    expect(policy.resourcesSince).toBe(40);
  });

  it.each([false, undefined, null])('is the app start after a first config that says %s', (enabled) => {
    const policy = new GleapNetworkLogPolicy();
    server(policy, enabled, 20);
    policy.startByApp(50);
    expect(policy.resourcesSince).toBe(50);
  });

  it('is not set by a cached off', () => {
    const turnedOn = new GleapNetworkLogPolicy();
    cached(turnedOn, false, 20);
    server(turnedOn, true, 40);
    expect(turnedOn.resourcesSince).toBe(0);

    const started = new GleapNetworkLogPolicy();
    cached(started, false, 20);
    started.startByApp(40);
    expect(started.resourcesSince).toBe(0);
  });

  it('is set when the server confirms a cached off', () => {
    const policy = new GleapNetworkLogPolicy();
    cached(policy, false, 20);
    server(policy, false, 30);
    server(policy, true, 40);
    expect(policy.resourcesSince).toBe(40);
  });

  it('is still set when a cached off follows a confirmed one', () => {
    const policy = new GleapNetworkLogPolicy();
    server(policy, false, 20);
    cached(policy, false, 30);
    server(policy, true, 40);
    expect(policy.resourcesSince).toBe(40);
  });

  it('is not set by an off the app start overrides', () => {
    const policy = new GleapNetworkLogPolicy();
    policy.startByApp(10);
    server(policy, false, 20);
    server(policy, true, 30);
    policy.startByApp(40);
    expect(policy.resourcesSince).toBe(0);
  });
});
