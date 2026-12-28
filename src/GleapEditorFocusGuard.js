const FOCUS_LOSS_EVENTS = Object.freeze(['blur', 'focusout']);
const FOCUS_EVENTS = Object.freeze(['focus', 'focusin']);
const INPUT_START_EVENTS = Object.freeze(['pointerdown', 'keydown']);
const INPUT_END_EVENTS = Object.freeze(['pointerup', 'pointercancel', 'keyup']);

const toggleListeners = (method, listeners) =>
  listeners.forEach(([types, listener]) => types.forEach((type) => window[method](type, listener, true)));

/**
 * Holds events back from the page until it is known whether the page may see them.
 * @returns {{ hold: (event: FocusEvent) => void, release: () => void, drop: () => void, isReleasing: () => boolean }}
 *   `release` sends the held events again, in order; `drop` forgets them.
 */
const createHeldEvents = () => {
  let held = [];
  let releasing = false;

  return {
    hold: (event) => {
      event.stopImmediatePropagation();
      held.push({ target: event.composedPath()[0], type: event.type, bubbles: event.bubbles });
    },
    release: () => {
      const events = held;
      held = [];
      releasing = true;
      events.forEach(({ target, type, bubbles }) => target.dispatchEvent(new FocusEvent(type, { bubbles, composed: true })));
      releasing = false;
    },
    drop: () => {
      held = [];
    },
    isReleasing: () => releasing,
  };
};

/**
 * Keeps the page from noticing that the focus moved into the editor's frame. Menus and dialogs
 * that close when they lose the focus would otherwise close before the author can pick inside them.
 * Every other focus loss reaches the page.
 * @param {HTMLElement} frameContainer - the element around the editor's frame.
 * @returns {() => void} stops the guard.
 */
export const startEditorFocusGuard = (frameContainer) => {
  const heldEvents = createHeldEvents();
  let pageInputActive = false;
  let settleTimer = null;
  const frameHasFocus = () => frameContainer.contains(document.activeElement);
  const setPageInput = (active) => () => {
    pageInputActive = active;
  };

  const settle = () => {
    clearTimeout(settleTimer);
    settleTimer = null;
    if (frameHasFocus()) {
      heldEvents.drop();
    } else {
      heldEvents.release();
    }
  };

  const onFocusLoss = (event) => {
    if (heldEvents.isReleasing()) {
      return;
    }
    if (!(event.target instanceof Element)) {
      // The key or button may come up outside of the page now.
      pageInputActive = false;
      if (frameHasFocus()) {
        event.stopImmediatePropagation();
      }
      return;
    }
    if (event.relatedTarget || pageInputActive) {
      return;
    }

    // While the element loses the focus, a frame taking it looks the same as a `blur()` by the
    // page: `document.activeElement` names the frame only after these events.
    heldEvents.hold(event);
    if (settleTimer === null) {
      settleTimer = setTimeout(settle, 0);
    }
  };

  // Keeps the order: the page hears of the loss before the next focus.
  const onFocus = () => {
    if (settleTimer !== null) {
      settle();
    }
  };

  const listeners = [
    [INPUT_START_EVENTS, setPageInput(true)],
    [INPUT_END_EVENTS, setPageInput(false)],
    [FOCUS_LOSS_EVENTS, onFocusLoss],
    [FOCUS_EVENTS, onFocus],
  ];
  toggleListeners('addEventListener', listeners);
  return () => {
    toggleListeners('removeEventListener', listeners);
    if (settleTimer !== null) {
      settle();
    }
  };
};
