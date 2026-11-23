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
  it('resolves a clean SAUCE fixture with fidelity full and the SAUCE grid size', async () => {
    const decoded = await decodeAnsi(BBS_ART, makeCtx('bbs-art.ans'));

    expect(decoded.fidelity).toBe('full');
    expect(decoded.losses).toEqual([]);
    expect(decoded.payload.cols).toBe(80);
    expect(decoded.payload.rows).toBe(13);
    expect(decoded.facts).toEqual({ cols: 80, rows: 13 });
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
