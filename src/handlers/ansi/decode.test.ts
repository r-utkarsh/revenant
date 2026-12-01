/**
 * @file        src/handlers/ansi/decode.test.ts
 * @purpose     Tests for the ANSI decode: clean fixture resolution, corrupt SAUCE, abort.
 * @covers      src/handlers/ansi/decode.ts
 * @spec        handler-ansi spec (REQ-AN-4), blueprint §8.4, §18
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeAnsi } from './decode.ts';
import { RevenantError } from '../../core/types.ts';
import type { DecodeContext } from '../../core/types.ts';

const BBS_ART = readFileSync(resolve(process.cwd(), 'fixtures/ansi/bbs-art.ans'));
const DIALUP = readFileSync(resolve(process.cwd(), 'fixtures/ansi/dialup-menu.ans'));

function makeCtx(filename: string, signal?: AbortSignal): DecodeContext {
  const controller = new AbortController();
  const progress = (): void => {
    /* no-op progress sink in tests */
  };
  return { signal: signal ?? controller.signal, progress, filename };
}

describe('ansi decode', () => {
  it('resolves a clean SAUCE fixture with fidelity full, growing past SAUCE rows when text wraps', async () => {
    const decoded = await decodeAnsi(BBS_ART, makeCtx('bbs-art.ans'));

    expect(decoded.fidelity).toBe('full');
    expect(decoded.losses).toEqual([]);
    expect(decoded.payload.cols).toBe(80);
    // SAUCE declares 13 lines; the last line wraps past column 80, so the grid keeps a 14th row
    // instead of overwriting row 13 (which used to lose the wrapped text).
    expect(decoded.payload.rows).toBe(14);
    expect(decoded.facts).toEqual({ cols: 80, rows: 14 });
    const lastRow = (decoded.payload.cells[13] ?? []).map((c) => c.char).join('').trimEnd();
    expect(lastRow).toBe('ndards.');
  });

  it('treats CR and LF as line control instead of dropping them', async () => {
    const text = new TextEncoder().encode('AB\r\nCD\nE');
    const decoded = await decodeAnsi(text, makeCtx('plain.ans'));
    const line = (r: number): string => (decoded.payload.cells[r] ?? []).map((c) => c.char).join('').trimEnd();
    expect(line(0)).toBe('AB');
    expect(line(1)).toBe('CD');
    expect(line(2)).toBe('  E');
  });

  it('honours cursor move counts and SGR 5 as blink (SGR 2 is faint, not blink)', async () => {
    const bytes = new TextEncoder().encode('\x1b[3CX\x1b[2mY\x1b[5mZ');
    const decoded = await decodeAnsi(bytes, makeCtx('moves.ans'));
    const row = decoded.payload.cells[0] ?? [];
    expect(row[3]?.char).toBe('X');
    expect(row[4]?.blink).toBe(false);
    expect(row[5]?.blink).toBe(true);
  });

  it('rejects SAUCE dimensions above the caps before allocating', async () => {
    const huge = new Uint8Array(BBS_ART);
    const tInfo1 = BBS_ART.length - 128 + 96;
    huge[tInfo1] = 0xff;
    huge[tInfo1 + 1] = 0xff;
    await expect(decodeAnsi(huge, makeCtx('bbs-art.ans'))).rejects.toMatchObject({ code: 'TOO_LARGE' });
  });

  it('rejects an escape sequence longer than 4 KB', async () => {
    const bytes = new Uint8Array(5000).fill(0x30);
    bytes[0] = 0x1b;
    bytes[1] = 0x5b;
    await expect(decodeAnsi(bytes, makeCtx('long.ans'))).rejects.toMatchObject({ code: 'TOO_LARGE' });
  });

  it('rejects art that grows past the row cap', async () => {
    const bytes = new TextEncoder().encode('\x1b[100000;1HX');
    await expect(decodeAnsi(bytes, makeCtx('tall.ans'))).rejects.toMatchObject({ code: 'TOO_LARGE' });
  });

  it('reports ignored escape sequences as losses', async () => {
    const decoded = await decodeAnsi(new TextEncoder().encode('\x1b[?7hA'), makeCtx('unk.ans'));
    expect(decoded.fidelity).toBe('partial');
    expect(decoded.losses.join(' ')).toContain('escape sequences ignored');
  });

  it('resolves a clean SAUCE fixture grid content from the art region', async () => {
    const decoded = await decodeAnsi(BBS_ART, makeCtx('bbs-art.ans'));

    // Art region excludes the EOF marker (0x1A) and the 128-byte SAUCE record.
    // bbs-art.ans: art = [0, 1232 - 1 - 128) = [0, 1103). First cell is the box corner.
    const firstRow = decoded.payload.cells[0] ?? [];
    // First painted cell is padding (two spaces), then the box corner at index 2.
    expect(firstRow[2]?.char).toBe('╔');
  });

  it('resolves a clean SAUCE fixture with defaults when SAUCE dims are absent', async () => {
    const decoded = await decodeAnsi(DIALUP, makeCtx('dialup-menu.ans'));

    expect(decoded.fidelity).toBe('full');
    expect(decoded.losses).toEqual([]);
    // dialup-menu.ans has no SAUCE -> default 80x24 grid.
    expect(decoded.payload.cols).toBe(80);
    expect(decoded.payload.rows).toBe(24);
  });

  it('throws CORRUPT when the SAUCE structure is invalid', async () => {
    const corrupt = new Uint8Array(BBS_ART);
    const fileSizeOffset = BBS_ART.length - 128 + 90;
    corrupt[fileSizeOffset] = (corrupt[fileSizeOffset] ?? 0) + 1;

    const promise = decodeAnsi(corrupt, makeCtx('bbs-art.ans'));
    await expect(promise).rejects.toBeInstanceOf(RevenantError);
    await expect(promise).rejects.toMatchObject({
      code: 'CORRUPT',
    });
  });

  it('throws ABORTED when the caller aborts', async () => {
    const controller = new AbortController();
    controller.abort();

    const promise = decodeAnsi(BBS_ART, makeCtx('bbs-art.ans', controller.signal));
    await expect(promise).rejects.toBeInstanceOf(RevenantError);
    await expect(promise).rejects.toMatchObject({
      code: 'ABORTED',
    });
  });
});
