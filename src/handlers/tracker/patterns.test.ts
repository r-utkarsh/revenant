/**
 * @file        src/handlers/tracker/patterns.test.ts
 * @purpose     Tests for the static pattern formatter against real jingle.mod bytes (offset 1084,
 *              inspected with the revenant-bytes hexdump) and hostile or out-of-range input.
 * @covers      src/handlers/tracker/patterns.ts, payload.patternData/orders from decode.ts
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMod } from './decode.ts';
import { noteName, patternRows } from './patterns.ts';

const JINGLE = new Uint8Array(readFileSync(resolve(process.cwd(), 'fixtures/tracker/jingle.mod')));
const ctx = { signal: new AbortController().signal, progress: (): void => {}, filename: 'jingle.mod' };

describe('tracker pattern view data', () => {
  it('formats row 0 of jingle.mod pattern 0 from the file bytes', async () => {
    const { payload } = await decodeMod(JINGLE, ctx);
    expect(payload.orders).toEqual([0]);
    expect(payload.patternData.length).toBe(1 * 64 * 4 * 4);
    const rows = patternRows(payload, 0);
    expect(rows).toHaveLength(64);
    // Bytes 01 AC 1F 06: period 428 = C-2, sample 1, effect F param 06. Bytes 00 00 0F 06: effect only.
    expect(rows[0]![0]).toBe('C-2 01 F06');
    expect(rows[0]![3]).toBe('--- .. F06');
    expect(rows.every((r) => r.length === 4 && r.every((c) => c.length === 10))).toBe(true);
  });

  it('returns no rows for a pattern that is not in the data', () => {
    const mod = { channels: 4, patternData: new Uint8Array(64 * 4 * 4) };
    expect(patternRows(mod, 1)).toEqual([]);
    expect(patternRows(mod, -1)).toEqual([]);
    expect(patternRows(mod, 0.5)).toEqual([]);
    expect(patternRows({ channels: 0, patternData: new Uint8Array(16) }, 0)).toEqual([]);
  });

  it('names table periods, and marks off-table ones instead of guessing', () => {
    expect(noteName(856)).toBe('C-1');
    expect(noteName(113)).toBe('B-3');
    expect(noteName(0)).toBe('---');
    expect(noteName(4000)).toBe('???');
  });
});
