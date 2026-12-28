/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pressElement } from './GleapElementPress';

const SEQUENCE = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'];

// jsdom has no PointerEvent.
class FakePointerEvent extends MouseEvent {
  constructor(type, init) {
    super(type, init);
    this.pointerType = init.pointerType;
  }
}

describe('pressElement', () => {
  let button;
  let events;

  beforeEach(() => {
    vi.stubGlobal('PointerEvent', FakePointerEvent);
    document.body.innerHTML = '<button><svg></svg></button>';
    button = document.querySelector('button');
    events = [];
    SEQUENCE.forEach((type) => document.addEventListener(type, (event) => events.push(event), { once: true }));
  });

  afterEach(() => vi.unstubAllGlobals());

  const types = () => events.map((event) => event.type);

  it('sends the events of a real press in order', () => {
    pressElement(button);
    expect(types()).toEqual(SEQUENCE);
  });

  it('presses with the primary mouse button, in the middle of the element', () => {
    button.getBoundingClientRect = () => ({ left: 10, top: 20, width: 100, height: 40 });
    pressElement(button);
    expect(events[0].pointerType).toBe('mouse');
    events.forEach((event) => {
      expect([event.button, event.clientX, event.clientY]).toEqual([0, 60, 40]);
      expect([event.bubbles, event.cancelable, event.composed]).toEqual([true, true, true]);
    });
    expect(events.map((event) => event.buttons)).toEqual([1, 1, 0, 0, 0]);
  });

  it('counts as one click of a person, not of the keyboard', () => {
    pressElement(button);
    expect(events[4].detail).toBe(1);
  });

  it('leaves out the mouse events when the page cancels the pointerdown, as a browser does', () => {
    button.addEventListener('pointerdown', (event) => event.preventDefault());
    pressElement(button);
    expect(types()).toEqual(['pointerdown', 'pointerup', 'click']);
  });

  it('opens a menu that toggles on click once', () => {
    let toggles = 0;
    button.addEventListener('click', () => (toggles += 1));
    pressElement(button);
    expect(toggles).toBe(1);
  });

  it('runs what a click does, such as checking a box', () => {
    document.body.innerHTML = '<input type="checkbox">';
    pressElement(document.querySelector('input'));
    expect(document.querySelector('input').checked).toBe(true);
  });

  it('presses an icon without a click method', () => {
    pressElement(document.querySelector('svg'));
    expect(types()).toEqual(SEQUENCE);
  });

  it('does not press a disabled control', () => {
    button.disabled = true;
    pressElement(button);
    expect(types()).toEqual([]);
  });
});
