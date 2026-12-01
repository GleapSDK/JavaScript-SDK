/** Methods of the page the SDK wrapped, so a stop can put the originals back. */
export class GleapMethodPatches {
  patches = new Map();

  /**
   * Wraps target[name], unless a wrapper of that name is still in place (a tool of the page may
   * sit on top of it). Throws when the page locked the method.
   * @param {object} patch
   * @param {object} patch.target
   * @param {string} patch.name
   * @param {function(Function): Function} patch.wrap gets the original, returns the wrapper
   */
  install({ target, name, wrap }) {
    if (this.patches.has(name)) {
      return;
    }
    const original = target[name];
    const wrapper = wrap(original);
    target[name] = wrapper;
    this.patches.set(name, { target, original, wrapper });
  }

  /**
   * Restores each method whose wrapper is still the installed one.
   */
  restore() {
    this.patches.forEach(({ target, original, wrapper }, name) => {
      try {
        if (target[name] === wrapper) {
          target[name] = original;
          this.patches.delete(name);
        }
      } catch (exp) {}
    });
  }
}
