/**
 * Presses an element the way a mouse does. Many menus open on `pointerdown` or `mousedown`, which
 * `element.click()` never sends.
 * @param {Element} element - the element to press.
 */
export const pressElement = (element) => {
  if (element.matches(':disabled')) {
    return;
  }

  const { left, top, width, height } = element.getBoundingClientRect();
  const shared = {
    bubbles: true,
    cancelable: true,
    composed: true,
    button: 0,
    clientX: left + width / 2,
    clientY: top + height / 2,
  };
  const mouse = (type, buttons) => element.dispatchEvent(new MouseEvent(type, { ...shared, buttons, detail: 1 }));
  const pointer = (type, buttons) =>
    element.dispatchEvent(
      new PointerEvent(type, {
        ...shared,
        buttons,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        // Without a size and pressure, libraries take the press for one of a screen reader.
        width: 1,
        height: 1,
        pressure: buttons ? 0.5 : 0,
      })
    );

  // A browser sends no mousedown and mouseup after a cancelled pointerdown.
  const sendsMouseEvents = pointer('pointerdown', 1);
  if (sendsMouseEvents) {
    mouse('mousedown', 1);
  }
  pointer('pointerup', 0);
  if (sendsMouseEvents) {
    mouse('mouseup', 0);
  }
  mouse('click', 0);
};
