/**
 * @file        src/ui/flow/exhibit-counter.test.ts
 * @purpose     Tests for exhibit numbers: increasing, persistent, independent of the Morgue, and safe
 *              with blocked or tampered storage.
 * @covers      src/ui/flow/exhibit-counter.ts
 */

import { describe, it, expect } from 'vitest';
import { createExhibitCounter, EXHIBIT_KEY } from './exhibit-counter.ts';

function memoryStorage(initial?: string): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } {
  const data = new Map<string, string>(initial === undefined ? [] : [[EXHIBIT_KEY, initial]]);
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

describe('exhibit counter', () => {
  it('counts 1, 2, 3 and keeps going past 51', () => {
    const counter = createExhibitCounter(memoryStorage());
    const seen = Array.from({ length: 60 }, () => counter.next());
    expect(seen.slice(0, 3)).toEqual([1, 2, 3]);
    expect(seen.at(-1)).toBe(60);
  });

  it('continues from the stored value after a reload', () => {
    const storage = memoryStorage();
    createExhibitCounter(storage).next();
    createExhibitCounter(storage).next();
    expect(createExhibitCounter(storage).next()).toBe(3);
  });

  it('ignores tampered values and starts again from 1', () => {
    expect(createExhibitCounter(memoryStorage('-5')).next()).toBe(1);
    expect(createExhibitCounter(memoryStorage('1e9')).next()).toBe(1);
    expect(createExhibitCounter(memoryStorage('<b>9</b>')).next()).toBe(1);
  });

  it('keeps counting in memory when storage throws', () => {
    const broken = {
      getItem: (): string | null => {
        throw new Error('blocked');
      },
      setItem: (): void => {
        throw new Error('quota');
      },
    };
    const counter = createExhibitCounter(broken);
    expect([counter.next(), counter.next()]).toEqual([1, 2]);
    expect(createExhibitCounter(null).next()).toBe(1);
  });
});
