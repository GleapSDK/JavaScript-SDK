/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startEditorFocusGuard } from './GleapEditorFocusGuard';

describe('startEditorFocusGuard', () => {
  let container;
  let hovered;
  let onFocusLoss;
  let stop;

  beforeEach(() => {
    document.body.innerHTML = '<div id="menu"><button></button></div><div id="editor"></div>';
    container = document.getElementById('editor');
    hovered = true;
    container.matches = (selector) => selector === ':hover' && hovered;
    onFocusLoss = vi.fn();
    document.getElementById('menu').addEventListener('focusout', onFocusLoss);
    stop = startEditorFocusGuard(container);
  });

  afterEach(() => stop());

  const loseFocus = (relatedTarget = null) =>
    document.querySelector('button').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget }));

  it('hides the focus loss from the page when the author clicks in the editor', () => {
    loseFocus();
    expect(onFocusLoss).not.toHaveBeenCalled();
  });

  it('reports the focus loss when the pointer is not over the editor', () => {
    hovered = false;
    loseFocus();
    expect(onFocusLoss).toHaveBeenCalledTimes(1);
  });

  it('reports focus that moves to another element of the page', () => {
    loseFocus(document.body);
    expect(onFocusLoss).toHaveBeenCalledTimes(1);
  });

  it('reports every focus loss after it stopped', () => {
    stop();
    loseFocus();
    expect(onFocusLoss).toHaveBeenCalledTimes(1);
  });
});
