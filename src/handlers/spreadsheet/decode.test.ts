/**
 * @file        src/handlers/spreadsheet/decode.test.ts
 * @purpose     Tests for the spreadsheet decode: SLK grid parse, DBF header/records parse,
 *              corrupt input, abort.
 * @covers      src/handlers/spreadsheet/decode.ts
 * @spec        handler-spreadsheet spec (REQ-SS-5), blueprint §8.2, §18
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeDbf, decodeSlk } from './decode.ts';
import { RevenantError } from '../../core/types.ts';
import type { DecodeContext } from '../../core/types.ts';

const VENDORS = readFileSync(resolve(process.cwd(), 'fixtures/spreadsheet/vendors.slk'));
const VENDORS_DBF = readFileSync(resolve(process.cwd(), 'fixtures/spreadsheet/vendors.dbf'));
const DOS_NAMES_DBF = readFileSync(resolve(process.cwd(), 'fixtures/spreadsheet/dos-names.dbf'));

function makeCtx(filename: string, signal?: AbortSignal): DecodeContext {
  const controller = new AbortController();
  const progress = (): void => {
    /* no-op progress sink in tests */
  };
  return { signal: signal ?? controller.signal, progress, filename };
}

function cellOf(cells: { row: number; col: number; value: string | number }[], row: number, col: number) {
  return cells.find((c) => c.row === row && c.col === col);
}

describe('spreadsheet decode', () => {
  it('parses a clean SLK fixture into a cell grid', async () => {
    const decoded = await decodeSlk(VENDORS, makeCtx('vendors.slk'));

    expect(decoded.fidelity).toBe('full');
    expect(decoded.payload.rows).toBeGreaterThan(0);
    expect(decoded.payload.cols).toBeGreaterThan(0);
    const nameCell = cellOf(decoded.payload.cells, 1, 1);
    expect(nameCell).not.toBeUndefined();
    expect(nameCell?.value).toBe('NAME');
  });

  it('parses string and numeric cell values', async () => {
    const decoded = await decodeSlk(VENDORS, makeCtx('vendors.slk'));

    const titleCell = cellOf(decoded.payload.cells, 1, 2);
    expect(titleCell?.value).toBe('TITLE');
    const yearCell = cellOf(decoded.payload.cells, 2, 3);
    expect(yearCell?.value).toBe(1843);
    const scoreCell = cellOf(decoded.payload.cells, 2, 4);
    expect(scoreCell?.value).toBe(99.5);
  });

  it('throws CORRUPT on malformed input', async () => {
    const corrupt = new Uint8Array([0x49, 0x44, 0x3b]); // 'ID;' incomplete
    const promise = decodeSlk(corrupt, makeCtx('bad.slk'));
    await expect(promise).rejects.toBeInstanceOf(RevenantError);
    await expect(promise).rejects.toMatchObject({ code: 'CORRUPT' });
  });

  it('throws ABORTED when the caller aborts', async () => {
    const controller = new AbortController();
    controller.abort();

    const promise = decodeSlk(VENDORS, makeCtx('vendors.slk', controller.signal));
    await expect(promise).rejects.toBeInstanceOf(RevenantError);
    await expect(promise).rejects.toMatchObject({ code: 'ABORTED' });
  });
});

describe('spreadsheet decode (dbf)', () => {
  it('parses a dBASE III fixture into a header row and records', async () => {
    const decoded = await decodeDbf(VENDORS_DBF, makeCtx('vendors.dbf'));

    expect(decoded.fidelity).toBe('full');
    const headerName = cellOf(decoded.payload.cells, 1, 1);
    expect(headerName?.value).toBe('NAME');
    const headerYear = cellOf(decoded.payload.cells, 1, 3);
    expect(headerYear?.value).toBe('YEAR');

    const firstRecordName = cellOf(decoded.payload.cells, 2, 1);
    expect(firstRecordName?.value).toBe('Ada Lovelace');
    const firstRecordYear = cellOf(decoded.payload.cells, 2, 3);
    expect(firstRecordYear?.value).toBe(1843);
    const firstRecordScore = cellOf(decoded.payload.cells, 2, 4);
    expect(firstRecordScore?.value).toBe(99.5);
  });

  it('parses the CP437 high-byte record from dos-names.dbf', async () => {
    const decoded = await decodeDbf(DOS_NAMES_DBF, makeCtx('dos-names.dbf'));

    const firstRecord = cellOf(decoded.payload.cells, 2, 1);
    expect(typeof firstRecord?.value).toBe('string');
    expect((firstRecord?.value as string).length).toBeGreaterThan(0);
  });

  it('throws CORRUPT on a truncated header', async () => {
    const truncated = VENDORS_DBF.subarray(0, 8);
    const promise = decodeDbf(truncated, makeCtx('bad.dbf'));
    await expect(promise).rejects.toBeInstanceOf(RevenantError);
    await expect(promise).rejects.toMatchObject({ code: 'CORRUPT' });
  });

  it('throws CORRUPT when the header terminator is missing', async () => {
    const corrupt = new Uint8Array(VENDORS_DBF);
    corrupt[0xa0] = 0x00; // header terminator expected 0x0D
    const promise = decodeDbf(corrupt, makeCtx('bad.dbf'));
    await expect(promise).rejects.toBeInstanceOf(RevenantError);
    await expect(promise).rejects.toMatchObject({ code: 'CORRUPT' });
  });

  it('throws ABORTED when the caller aborts', async () => {
    const controller = new AbortController();
    controller.abort();

    const promise = decodeDbf(VENDORS_DBF, makeCtx('vendors.dbf', controller.signal));
    await expect(promise).rejects.toBeInstanceOf(RevenantError);
    await expect(promise).rejects.toMatchObject({ code: 'ABORTED' });
  });
});

describe('spreadsheet caps and SYLK field order', () => {
  it('handles a cell-bomb SYLK quickly: huge coordinates are skipped, not iterated', async () => {
    const bomb = new TextEncoder().encode('ID;P\nC;Y99999999;X99999;K1\nC;Y1;X1;K2\nE\n');
    const started = Date.now();
    const decoded = await decodeSlk(bomb, makeCtx('bomb.slk'));
    expect(Date.now() - started).toBeLessThan(500);
    expect(decoded.payload.rows).toBe(1);
    expect(decoded.payload.cols).toBe(1);
    expect(decoded.fidelity).toBe('partial');
    expect(decoded.losses.join(' ')).toContain('skipped');
  });

  it('truncates a grid whose area exceeds 1,000,000 cells and reports it', async () => {
    const bomb = new TextEncoder().encode('ID;P\nC;Y1000000;X1;K1\nC;Y1;X2;K2\nE\n');
    const decoded = await decodeSlk(bomb, makeCtx('wide.slk'));
    expect(decoded.payload.rows * decoded.payload.cols).toBeLessThanOrEqual(1_000_000);
    expect(decoded.losses.join(' ')).toContain('truncated');
  });

  it('reads SYLK fields in any order, carries X/Y over, and unescapes ;;', async () => {
    const slk = new TextEncoder().encode('ID;P\nC;X2;Y3;E1+1;K2\nC;X3;K"a;;b"\nE\n');
    const decoded = await decodeSlk(slk, makeCtx('order.slk'));
    expect(cellOf(decoded.payload.cells, 3, 2)?.value).toBe(2);
    expect(cellOf(decoded.payload.cells, 3, 3)?.value).toBe('a;b');
    expect(decoded.losses[0]).toContain('formula');
  });

  it('strips control and bidi characters from cell text', async () => {
    const slk = new TextEncoder().encode('ID;P\nC;Y1;X1;K"a\u202Eb\u0007c"\nE\n');
    const decoded = await decodeSlk(slk, makeCtx('bidi.slk'));
    expect(cellOf(decoded.payload.cells, 1, 1)?.value).toBe('abc');
  });

  it('reports a truncated DBF instead of claiming full fidelity', async () => {
    const truncated = VENDORS_DBF.subarray(0, VENDORS_DBF.length - 40);
    const decoded = await decodeDbf(truncated, makeCtx('vendors.dbf'));
    expect(decoded.fidelity).toBe('partial');
    expect(decoded.losses.join(' ')).toContain('truncated');
  });
});
