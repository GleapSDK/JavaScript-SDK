/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startEditorFocusGuard } from './GleapEditorFocusGuard';

describe('startEditorFocusGuard', () => {
  let log;
  let stop;
  let button;
  let input;
  let frame;
  const onWindowBlur = () => log.push('window blur');

  const press = (type) => document.body.dispatchEvent(new Event(type, { bubbles: true }));

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="menu"><button></button><input></div><div id="editor"><iframe></iframe></div>';
    button = document.querySelector('button');
    input = document.querySelector('input');
    frame = document.querySelector('iframe');
    log = [];
    button.focus();
    button.addEventListener('blur', () => log.push('blur'));
    document.getElementById('menu').addEventListener('focusout', (event) => log.push(`focusout ${event.target.tagName}`));
    input.addEventListener('focus', () => log.push('input focus'));
    window.addEventListener('blur', onWindowBlur);
    stop = startEditorFocusGuard(document.getElementById('editor'));
  });

  afterEach(() => {
    stop();
    window.removeEventListener('blur', onWindowBlur);
    vi.useRealTimers();
  });

  // The browser reports a frame that takes the focus without a related target.
  const focusFrame = () => {
    button.blur();
    frame.focus();
  };

  it('hides the focus loss when the frame took the focus', () => {
    focusFrame();
    vi.runAllTimers();
    expect(log).toEqual([]);
  });

  it('hides it after an earlier press in the page ended', () => {
    press('pointerdown');
    press('pointerup');
    focusFrame();
    vi.runAllTimers();
    expect(log).toEqual([]);
  });

  it('hands a blur() by the page itself to the page, in order and once', () => {
    button.blur();
    vi.runAllTimers();
    expect(log).toEqual(['blur', 'focusout BUTTON']);
  });

  it('reports the loss before the page sees the next focus', () => {
    button.blur();
    input.focus();
    vi.runAllTimers();
    expect(log).toEqual(['blur', 'focusout BUTTON', 'input focus']);
  });

  it.each(['pointerdown', 'keydown'])('reports a loss at once that a %s in the page causes', (type) => {
    press(type);
    button.blur();
    expect(log).toEqual(['blur', 'focusout BUTTON']);
  });

  it('reports focus that moves to another element of the page at once', () => {
    input.focus();
    expect(log).toEqual(['blur', 'focusout BUTTON', 'input focus']);
  });

  it('hides the window blur only when the editor has the focus', () => {
    window.dispatchEvent(new FocusEvent('blur'));
    expect(log).toEqual(['window blur']);
    focusFrame();
    window.dispatchEvent(new FocusEvent('blur'));
    vi.runAllTimers();
    expect(log).toEqual(['window blur']);
  });

  it('reports what it still holds when it stops, and nothing is held after', () => {
    button.blur();
    stop();
    expect(log).toEqual(['blur', 'focusout BUTTON']);
    button.focus();
    button.blur();
    expect(log).toHaveLength(4);
  });
});
