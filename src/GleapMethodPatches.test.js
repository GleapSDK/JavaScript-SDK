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
});
