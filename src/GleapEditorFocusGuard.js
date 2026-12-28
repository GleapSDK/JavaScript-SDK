const FOCUS_LOSS_EVENTS = Object.freeze(['blur', 'focusout']);
const INPUT_START_EVENTS = Object.freeze(['pointerdown', 'keydown']);
const INPUT_END_EVENTS = Object.freeze(['pointerup', 'pointercancel', 'keyup']);

const toggleListeners = (method, listeners) =>
  listeners.forEach(([types, listener]) => types.forEach((type) => window[method](type, listener, true)));

/**
 * Keeps the page from noticing that the focus moved into the editor's frame. Menus and dialogs
 * that close when they lose the focus would otherwise close before the author can pick inside them.
 * @param {HTMLElement} frameContainer - the element around the editor's frame.
 * @returns {() => void} stops the guard.
 */
export const startEditorFocusGuard = (frameContainer) => {
  let pageInputActive = false;
  const onInputStart = () => {
    pageInputActive = true;
  };
  const onInputEnd = () => {
    pageInputActive = false;
  };

  // The browser does not say that a frame takes the focus: an element just loses it to nothing,
  // without a press or a key in the page. `:hover` does not match over a frame of another origin.
  const onFocusLoss = (event) => {
    const lostToFrame =
      event.target instanceof Element
        ? !event.relatedTarget && !pageInputActive
        : frameContainer.contains(document.activeElement);
    if (lostToFrame) {
      event.stopImmediatePropagation();
    }
  };

  const listeners = [
    [INPUT_START_EVENTS, onInputStart],
    [INPUT_END_EVENTS, onInputEnd],
    [FOCUS_LOSS_EVENTS, onFocusLoss],
  ];
  toggleListeners('addEventListener', listeners);
  return () => toggleListeners('removeEventListener', listeners);
};
