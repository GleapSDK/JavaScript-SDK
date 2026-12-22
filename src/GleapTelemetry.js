// Zero-dependency browser telemetry helpers for GleapMetaDataManager.
// Every accessor is SSR-safe and feature-detected so missing APIs never throw.

const BYTES_PER_MB = 1024 * 1024;

const BROWSER_RULES = [
  { name: 'Edge', pattern: /Edg(?:A|iOS)?\/([^\s;)]+)/ },
  { name: 'Opera', pattern: /(?:OPR|Opera)\/([^\s;)]+)/ },
  { name: 'Chrome', pattern: /CriOS\/([^\s;)]+)/ },
  { name: 'Firefox', pattern: /FxiOS\/([^\s;)]+)/ },
  { name: 'Firefox', pattern: /Firefox\/([^\s;)]+)/ },
  { name: 'Chrome', pattern: /Chrome\/([^\s;)]+)/ },
  { name: 'Microsoft Internet Explorer', pattern: /MSIE\s+([^\s;)]+)/ },
  { name: 'Microsoft Internet Explorer', pattern: /Trident\/.*?\brv:([^\s;)]+)/ },
];

const roundToOneDecimal = (value) => Math.round(value * 10) / 10;

const parseSafariVersion = (userAgent) => {
  const versionMatch = /Version\/([^\s;)]+)/.exec(userAgent);
  if (versionMatch) {
    return versionMatch[1];
  }
  const safariMatch = /Safari\/([^\s;)]+)/.exec(userAgent);
  return safariMatch ? safariMatch[1] : '';
};

/**
 * Parses browser name and version from a User-Agent string without deprecated navigator properties.
 * @param {string} userAgent
 * @returns {{ browser: string, fullVersion: string, browserName: string }}
 */
export const parseBrowserInfo = (userAgent) => {
  const ua = typeof userAgent === 'string' ? userAgent : '';
  let browser = 'Unknown';
  let fullVersion = '';

  if (ua.indexOf('Opera') !== -1 && /Version\/([^\s;)]+)/.test(ua)) {
    browser = 'Opera';
    fullVersion = /Version\/([^\s;)]+)/.exec(ua)[1];
  } else {
    let matched = false;
    for (let i = 0; i < BROWSER_RULES.length; i++) {
      const match = BROWSER_RULES[i].pattern.exec(ua);
      if (match) {
        browser = BROWSER_RULES[i].name;
        fullVersion = match[1];
        matched = true;
        break;
      }
    }
    if (!matched && ua.indexOf('Safari/') !== -1) {
      browser = 'Safari';
      fullVersion = parseSafariVersion(ua);
    } else if (!matched) {
      const fallback = /([A-Za-z][A-Za-z0-9._-]*)\/([^\s;)]+)\s*$/.exec(ua);
      if (fallback) {
        browser = fallback[1];
        fullVersion = fallback[2];
      }
    }
  }

  return {
    browser,
    fullVersion,
    browserName: fullVersion ? `${browser}(${fullVersion})` : browser,
  };
};

/**
 * Resolves a human-readable OS name from User-Agent, platform, and touch capabilities.
 * @param {{ userAgent?: string, platform?: string, maxTouchPoints?: number }} [info]
 * @returns {string}
 */
export const parseOsName = ({ userAgent = '', platform = '', maxTouchPoints = 0 } = {}) => {
  const ua = typeof userAgent === 'string' ? userAgent : '';
  const plat = typeof platform === 'string' ? platform : '';

  if (ua.indexOf('iPhone') !== -1) return 'iPhone';
  if (ua.indexOf('iPad') !== -1) return 'iPad';
  if (ua.indexOf('Macintosh') !== -1 && maxTouchPoints > 1) return 'iPad';
  if (ua.indexOf('Android') !== -1) return 'Android';
  if (ua.indexOf('CrOS') !== -1) return 'ChromeOS';
  if (ua.indexOf('Win') !== -1 || plat.indexOf('Win') !== -1) return 'Windows';
  if (ua.indexOf('Mac') !== -1 || plat.indexOf('Mac') !== -1) return 'MacOS';
  if (ua.indexOf('Linux') !== -1 || plat.indexOf('Linux') !== -1) return 'Linux';
  if (ua.indexOf('X11') !== -1) return 'UNIX';
  return 'Unknown OS';
};

const readNetworkSignals = (signals) => {
  if (typeof navigator === 'undefined' || !navigator) {
    return;
  }
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (navigator.onLine === false) {
    signals.networkStatus = 'offline';
  } else if (connection && typeof connection.effectiveType === 'string' && connection.effectiveType) {
    signals.networkStatus = connection.effectiveType;
  } else {
    signals.networkStatus = 'online';
  }

  if (connection && typeof connection === 'object') {
    if (typeof connection.downlink === 'number' && isFinite(connection.downlink)) {
      signals.networkDownlink = connection.downlink;
    }
    if (typeof connection.rtt === 'number' && isFinite(connection.rtt)) {
      signals.networkRtt = connection.rtt;
    }
    if (typeof connection.saveData === 'boolean') {
      signals.networkSaveData = connection.saveData;
    }
  }
};

const readHardwareAndMemorySignals = (signals) => {
  if (typeof navigator !== 'undefined' && navigator) {
    if (typeof navigator.deviceMemory === 'number' && isFinite(navigator.deviceMemory)) {
      signals.deviceMemory = navigator.deviceMemory;
    }
    if (typeof navigator.hardwareConcurrency === 'number' && isFinite(navigator.hardwareConcurrency)) {
      signals.cpuCores = navigator.hardwareConcurrency;
    }
  }
  if (typeof performance !== 'undefined' && performance && performance.memory) {
    const mem = performance.memory;
    if (typeof mem.usedJSHeapSize === 'number' && isFinite(mem.usedJSHeapSize)) {
      signals.jsHeapUsedMB = roundToOneDecimal(mem.usedJSHeapSize / BYTES_PER_MB);
    }
    if (typeof mem.jsHeapSizeLimit === 'number' && isFinite(mem.jsHeapSizeLimit)) {
      signals.jsHeapLimitMB = roundToOneDecimal(mem.jsHeapSizeLimit / BYTES_PER_MB);
    }
  }
};

const readDisplaySignals = (signals) => {
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (typeof tz === 'string' && tz.length > 0) {
        signals.timezone = tz;
      }
    }
  } catch (exp) {}

  if (typeof document !== 'undefined' && document && typeof document.visibilityState === 'string') {
    signals.visibilityState = document.visibilityState;
  }

  try {
    if (typeof window !== 'undefined' && window && typeof window.matchMedia === 'function') {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      if (media && typeof media.matches === 'boolean') {
        signals.colorScheme = media.matches ? 'dark' : 'light';
      }
    }
  } catch (exp) {}
};

/**
 * Collects zero-dependency browser environment signals (network, memory, CPU, timezone, visibility, color scheme).
 * @returns {Record<string, *>}
 */
export const collectBrowserSignals = () => {
  const signals = {};
  try {
    readNetworkSignals(signals);
  } catch (exp) {}
  try {
    readHardwareAndMemorySignals(signals);
  } catch (exp) {}
  try {
    readDisplaySignals(signals);
  } catch (exp) {}
  return signals;
};
