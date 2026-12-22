const WEBGL_CONTEXTS = ['webgl', 'webgl2', 'experimental-webgl'];

/**
 * Lets screenshots read WebGL canvases (maps, charts, 3D). A browser clears their drawing buffer
 * after each frame unless preserveDrawingBuffer was set when the page created the context, so this
 * has to be in place before the page draws. Other contexts and pages that locked the method stay
 * as they are.
 */
export const keepWebGLCanvasesReadable = () => {
  try {
    const prototype = HTMLCanvasElement.prototype;
    const nativeGetContext = prototype.getContext;
    if (nativeGetContext.isGleapWrapper) {
      return;
    }
    const getContext = function (type, attributes) {
      if (WEBGL_CONTEXTS.indexOf(type) === -1) {
        return nativeGetContext.apply(this, arguments);
      }
      return nativeGetContext.call(this, type, { ...attributes, preserveDrawingBuffer: true });
    };
    getContext.isGleapWrapper = true;
    prototype.getContext = getContext;
  } catch (exp) {}
};
