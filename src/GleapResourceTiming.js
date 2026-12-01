const REQUEST_INITIATORS = ['xmlhttprequest', 'fetch'];

const performanceTimeOrigin = (performance) => {
  if (typeof performance.timeOrigin === 'number' && performance.timeOrigin > 0) {
    return performance.timeOrigin;
  }
  if (performance.timing && performance.timing.navigationStart > 0) {
    return performance.timing.navigationStart;
  }
  return Date.now() - performance.now();
};

/**
 * The browser's Resource Timing entries as timing-only network logs.
 * @param {object} options
 * @param {boolean} options.includeAll every resource, not only fetch and XMLHttpRequest
 * @param {number} options.since performance.now() from which on entries count
 * @param {function(PerformanceResourceTiming): boolean} options.isExcluded
 * @returns {Array}
 */
export const readResourceLogs = ({ includeAll, since, isExcluded }) => {
  const result = [];
  if (typeof window === 'undefined' || !window.performance || typeof window.performance.getEntriesByType !== 'function') {
    return result;
  }
  const timeOrigin = performanceTimeOrigin(window.performance);
  const resources = window.performance.getEntriesByType('resource');
  for (let i = 0; i < resources.length; i++) {
    const resource = resources[i];
    if (!resource || !resource.name || resource.startTime < since) {
      continue;
    }
    if (!includeAll && REQUEST_INITIATORS.indexOf(resource.initiatorType) === -1) {
      continue;
    }
    if (isExcluded(resource)) {
      continue;
    }
    const start = timeOrigin + resource.startTime;
    result.push({
      type: 'RESOURCE',
      date: new Date(isFinite(start) ? start : Date.now()).toISOString(),
      url: resource.name,
      duration: Math.round(resource.duration),
      initiatorType: resource.initiatorType,
    });
  }
  return result;
};
