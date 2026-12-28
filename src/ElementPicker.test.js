/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ElementPicker from './ElementPicker';

const PRESS_EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'touchstart', 'touchend'];

describe('ElementPicker', () => {
  let picker;
  let outsidePress;
  let onClick;

  const press = (element, type) => {
    const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
    element.dispatchEvent(event);
    return event;
  };

  beforeEach(() => {
    document.body.innerHTML = '<div id="page"></div><div class="editor-ui"></div>';
    document.elementFromPoint = () => document.getElementById('page');
    outsidePress = vi.fn();
    PRESS_EVENTS.forEach((type) => document.addEventListener(type, outsidePress, true));
    onClick = vi.fn();
    picker = new ElementPicker();
    picker.start({ useShadowDOM: false, onClick, elementFilter: (el) => !el.classList.contains('editor-ui') });
  });

  afterEach(() => {
    picker.stop();
    PRESS_EVENTS.forEach((type) => document.removeEventListener(type, outsidePress, true));
    delete document.elementFromPoint;
  });

  it.each(PRESS_EVENTS)('keeps %s from the page while picking, so open menus stay open', (type) => {
    press(document.getElementById('page'), type);
    expect(outsidePress).not.toHaveBeenCalled();
  });

  it('keeps the focus where it is on a press', () => {
    expect(press(document.getElementById('page'), 'mousedown').defaultPrevented).toBe(true);
  });

  it('lets presses on elements the filter excludes through', () => {
    press(document.querySelector('.editor-ui'), 'mousedown');
    expect(outsidePress).toHaveBeenCalledTimes(1);
  });

  it('gives presses back to the page once it stops', () => {
    picker.stop();
    expect(press(document.getElementById('page'), 'mousedown').defaultPrevented).toBe(false);
    expect(outsidePress).toHaveBeenCalledTimes(1);
  });
});
