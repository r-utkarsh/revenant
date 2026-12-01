/**
 * @file        src/ui/flow/morgue-store.test.ts
 * @purpose     Morgue backend selection: metadata-only records and fallback to memory on failure.
 * @covers      src/ui/flow/morgue-store.ts
 */
import { describe, it, expect } from 'vitest';
import { createMorgueStore, toMorgueEntry } from './morgue-store.ts';

const SHA = 'a'.repeat(64);

describe('morgue store', () => {
  it('builds a metadata-only entry with a sanitised name', () => {
    const entry = toMorgueEntry({ filename: '..\u202Eevil.ans', sizeBytes: 10, sha256: SHA }, 'ansi');
    expect(Object.keys(entry).sort()).toEqual(['formatId', 'id', 'name', 'sha256', 'size', 'timestamp']);
    expect(entry.name).toBe('evil.ans');
    expect(entry.id.length).toBeGreaterThan(0);
  });

  it('works without IndexedDB (jsdom) by falling back to memory, and Clear empties it', async () => {
    const store = createMorgueStore();
    await store.add(toMorgueEntry({ filename: 'a.pcx', sizeBytes: 1, sha256: SHA }, 'pcx'));
    expect((await store.list()).map((e) => e.name)).toEqual(['a.pcx']);
    await store.clear();
    expect(await store.list()).toEqual([]);
  });
});
