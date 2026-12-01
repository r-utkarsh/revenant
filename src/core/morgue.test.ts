/**
 * @file        src/core/morgue.test.ts
 * @purpose     Tests for MorgueStore: add/list/clear, validation, sanitisation on read.
 * @covers      src/core/morgue.ts
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { validateMorgueEntry, InMemoryMorgue, idsToPrune, MORGUE_LIMIT, type MorgueEntry } from './morgue.ts';

function makeEntry(overrides: Partial<MorgueEntry> = {}): MorgueEntry {
  return {
    id: 'id-' + Math.random().toString(36).slice(2),
    name: 'sample.swf',
    size: 1234,
    sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    formatId: 'swf',
    timestamp: Date.now(),
    ...overrides,
  };
}

describe('validateMorgueEntry', () => {
  it('accepts a valid entry', () => {
    const entry = makeEntry();
    expect(validateMorgueEntry(entry)).toEqual({
      ...entry,
      name: entry.name,
    });
  });

  it('rejects non-objects', () => {
    expect(validateMorgueEntry(null)).toBeNull();
    expect(validateMorgueEntry(42)).toBeNull();
    expect(validateMorgueEntry('string')).toBeNull();
  });

  it('rejects missing or empty id', () => {
    expect(validateMorgueEntry({ ...makeEntry(), id: '' })).toBeNull();
    expect(validateMorgueEntry({ ...makeEntry(), id: undefined })).toBeNull();
  });

  it('rejects missing or empty name', () => {
    expect(validateMorgueEntry({ ...makeEntry(), name: '' })).toBeNull();
    expect(validateMorgueEntry({ ...makeEntry(), name: undefined })).toBeNull();
  });

  it('rejects invalid size', () => {
    expect(validateMorgueEntry({ ...makeEntry(), size: -1 })).toBeNull();
    expect(validateMorgueEntry({ ...makeEntry(), size: Infinity })).toBeNull();
    expect(validateMorgueEntry({ ...makeEntry(), size: '123' as unknown as number })).toBeNull();
  });

  it('rejects invalid sha256', () => {
    expect(validateMorgueEntry({ ...makeEntry(), sha256: 'not-hex' })).toBeNull();
    expect(validateMorgueEntry({ ...makeEntry(), sha256: '0'.repeat(63) })).toBeNull();
    expect(validateMorgueEntry({ ...makeEntry(), sha256: '0'.repeat(65) })).toBeNull();
    expect(validateMorgueEntry({ ...makeEntry(), sha256: 'G'.repeat(64) })).toBeNull();
  });

  it('rejects missing formatId or timestamp', () => {
    expect(validateMorgueEntry({ ...makeEntry(), formatId: '' })).toBeNull();
    expect(validateMorgueEntry({ ...makeEntry(), timestamp: 0 })).toBeNull();
    expect(validateMorgueEntry({ ...makeEntry(), timestamp: -1 })).toBeNull();
  });

  it('sanitises name on read', () => {
    const entry = validateMorgueEntry({ ...makeEntry(), name: 'evil\u202Ename.swf' });
    expect(entry!.name).toBe('evilname.swf');
  });

  it('drops unknown fields (bytes, payload)', () => {
    const source = makeEntry();
    const entry = validateMorgueEntry({
      ...source,
      bytes: new Uint8Array([1, 2, 3]),
      payload: { secret: true },
      extra: 'ignored',
    });
    expect(entry).not.toHaveProperty('bytes');
    expect(entry).not.toHaveProperty('payload');
    expect(entry).not.toHaveProperty('extra');
    expect(entry!.id).toBe(source.id);
  });
});

describe('InMemoryMorgue', () => {
  let morgue: InMemoryMorgue;

  beforeEach(() => {
    morgue = new InMemoryMorgue();
  });

  it('adds and lists entries', async () => {
    const entry = makeEntry();
    await morgue.add(entry);
    const list = await morgue.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: entry.id, name: entry.name });
  });

  it('clears all entries', async () => {
    await morgue.add(makeEntry());
    await morgue.add(makeEntry());
    expect((await morgue.list())).toHaveLength(2);
    await morgue.clear();
    expect((await morgue.list())).toHaveLength(0);
  });

  it('returns copies on read (mutation does not affect store)', async () => {
    const entry = makeEntry();
    await morgue.add(entry);
    const list = await morgue.list();
    list[0].name = 'mutated.swf';
    const again = await morgue.list();
    expect(again[0].name).toBe('sample.swf');
  });

  it('adds entries with same id replaces', async () => {
    const id = 'fixed-id';
    await morgue.add({ ...makeEntry(), id });
    await morgue.add({ ...makeEntry(), id, name: 'new.swf' });
    const list = await morgue.list();
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('new.swf');
  });
});


describe('Morgue limit (MORGUE_LIMIT = 50)', () => {
  it('keeps only the newest 50 entries after 60 adds', async () => {
    const morgue = new InMemoryMorgue();
    for (let i = 1; i <= 60; i += 1) await morgue.add(makeEntry({ id: `e${i}`, timestamp: 1_000 + i }));
    const list = await morgue.list();
    expect(MORGUE_LIMIT).toBe(50);
    expect(list).toHaveLength(50);
    expect(list.map((e) => e.id)).not.toContain('e10');
    expect(list.map((e) => e.id)).toContain('e11');
    expect(list.map((e) => e.id)).toContain('e60');
  });

  it('always keeps the entry just added, even with an older clock', async () => {
    const records = Array.from({ length: 50 }, (_, i) => makeEntry({ id: `n${i}`, timestamp: 10_000 + i }));
    const added = makeEntry({ id: 'late', timestamp: 1 });
    const drop = idsToPrune([...records, added], 'late');
    expect(drop).toEqual(['n0']);
  });

  it('drops invalid records (tampered storage) and never more than needed', () => {
    const records = [makeEntry({ id: 'ok', timestamp: 5 }), { id: 'bad', name: 'x', bytes: [1, 2] }, 'garbage', null];
    expect(idsToPrune(records, 'ok')).toEqual(['bad']);
  });
});
