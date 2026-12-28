/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startEditorFocusGuard } from './GleapEditorFocusGuard';

describe('startEditorFocusGuard', () => {
  let onFocusLoss;
  let stop;

  const send = (type) => document.body.dispatchEvent(new Event(type, { bubbles: true }));
  const loseFocus = (relatedTarget = null) =>
    document.querySelector('button').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget }));

  beforeEach(() => {
    document.body.innerHTML = '<div id="menu"><button></button></div><div id="editor"><iframe></iframe></div>';
    onFocusLoss = vi.fn();
    document.getElementById('menu').addEventListener('focusout', onFocusLoss);
    window.addEventListener('blur', onFocusLoss);
    stop = startEditorFocusGuard(document.getElementById('editor'));
  });

  afterEach(() => {
    stop();
    window.removeEventListener('blur', onFocusLoss);
  });

  it('hides the focus loss from the page when the frame takes the focus', () => {
    loseFocus();
    expect(onFocusLoss).not.toHaveBeenCalled();
  });

  it('hides it after an earlier press in the page ended', () => {
    send('pointerdown');
    send('pointerup');
    loseFocus();
    expect(onFocusLoss).not.toHaveBeenCalled();
  });

  it.each(['pointerdown', 'keydown'])('reports a focus loss that a %s in the page causes', (type) => {
    send(type);
    loseFocus();
    expect(onFocusLoss).toHaveBeenCalledTimes(1);
  });

  it('reports focus that moves to another element of the page', () => {
    loseFocus(document.body);
    expect(onFocusLoss).toHaveBeenCalledTimes(1);
  });

  it('hides the window blur only when the editor has the focus', () => {
    window.dispatchEvent(new FocusEvent('blur'));
    expect(onFocusLoss).toHaveBeenCalledTimes(1);
    document.querySelector('iframe').focus();
    onFocusLoss.mockClear();
    window.dispatchEvent(new FocusEvent('blur'));
    expect(onFocusLoss).not.toHaveBeenCalled();
  });

  it('reports every focus loss after it stopped', () => {
    stop();
    loseFocus();
    expect(onFocusLoss).toHaveBeenCalledTimes(1);
  });
});
