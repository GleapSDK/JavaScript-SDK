// The listeners the SDK's long-lived parts have on the customer's page. Gleap.destroy takes them
// off, and the next Gleap.initialize puts them back: the parts stay, with the urls the app set.

let entries = [];
let isAttached = true;

const addToPage = ({ target, type, listener }) => target.addEventListener(type, listener);
const removeFromPage = ({ target, type, listener }) => target.removeEventListener(type, listener);

/**
 * Listens on the page while the SDK is in use.
 * @param {EventTarget} target
 * @param {Object<string, Function>} listeners by event name
 * @returns {function(): void} removes these listeners for good
 */
export const addPageListeners = (target, listeners) => {
  const added = Object.keys(listeners).map((type) => ({ target, type, listener: listeners[type] }));
  entries = entries.concat(added);
  if (isAttached) {
    added.forEach(addToPage);
  }
  return () => {
    entries = entries.filter((entry) => added.indexOf(entry) === -1);
    added.forEach(removeFromPage);
  };
};

/** Takes every listener off the page until attachPageListeners. */
export const detachPageListeners = () => {
  isAttached = false;
  entries.forEach(removeFromPage);
};

/** Puts the listeners back after detachPageListeners. */
export const attachPageListeners = () => {
  if (!isAttached) {
    isAttached = true;
    entries.forEach(addToPage);
  }
};
