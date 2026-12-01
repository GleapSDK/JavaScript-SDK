/** Methods of the page the SDK wrapped, so a stop can put the originals back. */
export class GleapMethodPatches {
  patches = new Map();

  /**
   * Wraps target[name], unless a wrapper of that name is still in place (a tool of the page may
   * sit on top of it; one the page dropped itself looks the same and is not renewed). Throws when the page locked the method.
   * @param {object} patch
   * @param {object} patch.target
   * @param {string} patch.name
   * @param {function(Function, function(): boolean): Function} patch.wrap gets the original and
   * whether the wrapper is still in use (a page may have saved one we removed), returns the wrapper
   */
  install({ target, name, wrap }) {
    if (this.patches.has(name)) {
      return;
    }
    const original = target[name];
    const patch = { target, original, isActive: true };
    patch.wrapper = wrap(original, () => patch.isActive);
    target[name] = patch.wrapper;
    this.patches.set(name, patch);
  }

  /**
   * Restores each method whose wrapper is still the installed one.
   */
  restore() {
    this.patches.forEach((patch, name) => {
      const { target, original, wrapper } = patch;
      try {
        if (target[name] === wrapper) {
          target[name] = original;
          patch.isActive = false;
          this.patches.delete(name);
        }
      } catch (exp) {}
    });
  }
}
