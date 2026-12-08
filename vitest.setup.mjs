import { afterAll } from 'vitest';

// The SDK starts intervals it never stops (a page lives as long as they do). In a test they outlive the file: one that
// fires after the file's DOM is gone throws "window is not defined" and fails the whole run. Stop them with the file.
const startInterval = globalThis.setInterval;
const stopInterval = globalThis.clearInterval;
const started = new Set();

globalThis.setInterval = (...args) => {
  const id = startInterval(...args);
  started.add(id);
  return id;
};

afterAll(() => {
  started.forEach((id) => stopInterval(id));
  started.clear();
});
