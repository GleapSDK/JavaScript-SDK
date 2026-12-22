import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepWebGLCanvasesReadable } from './GleapWebGLCapture';

let nativeGetContext;

beforeEach(() => {
  nativeGetContext = vi.fn(() => 'context');
  class HTMLCanvasElement {}
  HTMLCanvasElement.prototype.getContext = nativeGetContext;
  vi.stubGlobal('HTMLCanvasElement', HTMLCanvasElement);
});

afterEach(() => vi.unstubAllGlobals());

describe('keepWebGLCanvasesReadable', () => {
  it.each(['webgl', 'webgl2', 'experimental-webgl'])('keeps the drawing buffer of a %s context', (type) => {
    keepWebGLCanvasesReadable();
    const canvas = new HTMLCanvasElement();

    expect(canvas.getContext(type, { alpha: false })).toBe('context');
    expect(nativeGetContext).toHaveBeenCalledWith(type, { alpha: false, preserveDrawingBuffer: true });
    expect(nativeGetContext.mock.contexts[0]).toBe(canvas);
  });

  it('passes other contexts through untouched', () => {
    keepWebGLCanvasesReadable();
    const attributes = { willReadFrequently: true };
    new HTMLCanvasElement().getContext('2d', attributes);
    new HTMLCanvasElement().getContext('webgpu');

    expect(nativeGetContext.mock.calls).toEqual([['2d', attributes], ['webgpu']]);
    expect(nativeGetContext.mock.calls[0][1]).toBe(attributes);
  });

  it('wraps once and leaves a locked method alone', () => {
    keepWebGLCanvasesReadable();
    const wrapped = HTMLCanvasElement.prototype.getContext;
    keepWebGLCanvasesReadable();
    expect(HTMLCanvasElement.prototype.getContext).toBe(wrapped);

    HTMLCanvasElement.prototype.getContext = nativeGetContext;
    Object.freeze(HTMLCanvasElement.prototype);
    expect(() => keepWebGLCanvasesReadable()).not.toThrow();
    expect(HTMLCanvasElement.prototype.getContext).toBe(nativeGetContext);
  });
});
