import { describe, expect, it } from 'vitest';
import { GleapMethodPatches } from './GleapMethodPatches';

const addOne = (original) => (value) => original(value) + 1;

describe('GleapMethodPatches', () => {
  it('wraps a method once and restores it', () => {
    const original = (value) => value;
    const target = { run: original };
    const patches = new GleapMethodPatches();
    patches.install({ target, name: 'run', wrap: addOne });
    patches.install({ target, name: 'run', wrap: addOne });
    expect(target.run(1)).toBe(2);
    patches.restore();
    expect(target.run).toBe(original);
    patches.install({ target, name: 'run', wrap: addOne });
    expect(target.run(1)).toBe(2);
  });

  it('keeps a wrapper on top of ours and does not wrap again below it', () => {
    const target = { run: (value) => value };
    const patches = new GleapMethodPatches();
    patches.install({ target, name: 'run', wrap: addOne });
    const ours = target.run;
    const onTop = (value) => ours(value) * 10;
    target.run = onTop;
    patches.restore();
    patches.install({ target, name: 'run', wrap: addOne });
    expect(target.run).toBe(onTop);
    expect(target.run(1)).toBe(20);
  });

  it('does not throw when a wrapped method was locked since', () => {
    const target = { run: (value) => value };
    const patches = new GleapMethodPatches();
    patches.install({ target, name: 'run', wrap: addOne });
    Object.freeze(target);
    expect(() => patches.restore()).not.toThrow();
  });

  describe('isActive', () => {
    const run = (value) => value;
    // Wrappers that tell whether they are active, newest last.
    const installAsking = (patches, target, asked) =>
      patches.install({
        target,
        name: 'run',
        wrap: (original, isActive) => {
          asked.push(isActive);
          return (value) => original(value);
        },
      });

    it('is true while the wrapper is installed and false once restore removed it', () => {
      const target = { run };
      const patches = new GleapMethodPatches();
      const asked = [];
      installAsking(patches, target, asked);
      expect(asked[0]()).toBe(true);
      patches.restore();
      expect(asked[0]()).toBe(false);
    });

    it('stays false for a removed wrapper when a new one is installed', () => {
      const target = { run };
      const patches = new GleapMethodPatches();
      const asked = [];
      installAsking(patches, target, asked);
      patches.restore();
      installAsking(patches, target, asked);
      expect(asked.map((isActive) => isActive())).toEqual([false, true]);
    });

    it('stays true for a wrapper restore could not remove', () => {
      const buried = { run };
      const buriedPatches = new GleapMethodPatches();
      const asked = [];
      installAsking(buriedPatches, buried, asked);
      const ours = buried.run;
      buried.run = (value) => ours(value);
      buriedPatches.restore();
      expect(asked[0]()).toBe(true);

      const locked = { run };
      const lockedPatches = new GleapMethodPatches();
      installAsking(lockedPatches, locked, asked);
      Object.freeze(locked);
      lockedPatches.restore();
      expect(asked[1]()).toBe(true);
    });

    it('is false once a wrapper that was buried is removed', () => {
      const target = { run };
      const patches = new GleapMethodPatches();
      const asked = [];
      installAsking(patches, target, asked);
      const ours = target.run;
      target.run = (value) => ours(value);
      patches.restore();
      target.run = ours;
      patches.restore();
      expect(target.run).toBe(run);
      expect(asked[0]()).toBe(false);
    });
  });
});
