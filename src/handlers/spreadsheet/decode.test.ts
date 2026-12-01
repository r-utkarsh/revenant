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
import { cellText, decodeDbf, decodeSlk, type Cell } from './decode.ts';
import { toCsv } from './exporters.ts';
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

/** Minimal dBASE III file built in the test: header, descriptors, 0x0D, records, 0x1A. */
function makeDbf(
  driver: number,
  fields: { name: string; type: string; length: number; decimals?: number }[],
  records: (string | number[])[][],
): Uint8Array {
  const headerSize = 32 + 32 * fields.length + 1;
  const recordSize = 1 + fields.reduce((sum, f) => sum + f.length, 0);
  const out = new Uint8Array(headerSize + recordSize * records.length + 1);
  const view = new DataView(out.buffer);
  out[0] = 0x03;
  view.setUint32(4, records.length, true);
  view.setUint16(8, headerSize, true);
  view.setUint16(10, recordSize, true);
  out[29] = driver;
  fields.forEach((f, i) => {
    const at = 32 + i * 32;
    for (let c = 0; c < f.name.length; c += 1) out[at + c] = f.name.charCodeAt(c);
    out[at + 11] = f.type.charCodeAt(0);
    out[at + 16] = f.length;
    out[at + 17] = f.decimals ?? 0;
  });
  out[headerSize - 1] = 0x0d;
  records.forEach((record, r) => {
    let at = headerSize + r * recordSize;
    out[at] = 0x20;
    at += 1;
    fields.forEach((f, i) => {
      const value = record[i] ?? '';
      const bytes = typeof value === 'string' ? Array.from(value, (ch) => ch.charCodeAt(0)) : value;
      for (let c = 0; c < f.length; c += 1) out[at + c] = bytes[c] ?? 0x20;
      at += f.length;
    });
  });
  out[out.length - 1] = 0x1a;
  return out;
}

describe('spreadsheet decode (dbf field types and code pages)', () => {
  const NAME = { name: 'NAME', type: 'C', length: 12 };

  it('keeps the declared decimals of N fields (0.50, 1234.50) in the view text and CSV', async () => {
    const dbf = makeDbf(
      0x00,
      [NAME, { name: 'PRICE', type: 'N', length: 8, decimals: 2 }, { name: 'QTY', type: 'N', length: 4 }],
      [
        ['Modem', '    0.50', '   3'],
        ['Terminal', ' 1234.50', '  12'],
        ['Negative', '   -2.00', '  -1'],
      ],
    );
    const decoded = await decodeDbf(dbf, makeCtx('prices.dbf'));
    const price = cellOf(decoded.payload.cells, 2, 2) as Cell;
    expect(price.value).toBe(0.5);
    expect(cellText(price)).toBe('0.50');
    expect(cellText(cellOf(decoded.payload.cells, 3, 2) as Cell)).toBe('1234.50');
    expect(cellText(cellOf(decoded.payload.cells, 4, 2) as Cell)).toBe('-2.00');
    // A field without decimals keeps the plain number and gets no text.
    expect((cellOf(decoded.payload.cells, 2, 3) as Cell).text).toBeUndefined();
    expect(toCsv(decoded).split('\n')).toEqual(['NAME,PRICE,QTY', 'Modem,0.50,3', 'Terminal,1234.50,12', 'Negative,-2.00,-1']);
  });

  it('ignores a decimal count that does not fit the field', async () => {
    const dbf = makeDbf(0x00, [{ name: 'N', type: 'N', length: 3, decimals: 200 }], [['  7']]);
    const decoded = await decodeDbf(dbf, makeCtx('odd.dbf'));
    const cell = cellOf(decoded.payload.cells, 2, 1) as Cell;
    expect(cell.value).toBe(7);
    expect(cellText(cell)).toBe('7');
  });

  it('shows logical fields as true/false and dates as YYYY-MM-DD', async () => {
    const dbf = makeDbf(
      0x00,
      [NAME, { name: 'ACTIVE', type: 'L', length: 1 }, { name: 'JOINED', type: 'D', length: 8 }],
      [
        ['Acme', 'T', '19930412'],
        ['Modem', 'f', '19950101'],
        ['Unset', '?', '        '],
        ['Odd', 'y', '19931340'],
      ],
    );
    const decoded = await decodeDbf(dbf, makeCtx('types.dbf'));
    expect(cellOf(decoded.payload.cells, 2, 2)?.value).toBe('true');
    expect(cellOf(decoded.payload.cells, 2, 3)?.value).toBe('1993-04-12');
    expect(cellOf(decoded.payload.cells, 3, 2)?.value).toBe('false');
    expect(cellOf(decoded.payload.cells, 4, 2)).toBeUndefined();
    expect(cellOf(decoded.payload.cells, 4, 3)).toBeUndefined();
    expect(cellOf(decoded.payload.cells, 5, 2)?.value).toBe('true');
    // Month 13 is not a date: the value stays exactly as the file wrote it.
    expect(cellOf(decoded.payload.cells, 5, 3)?.value).toBe('19931340');
  });

  it('reports no code-page loss when the text is plain ASCII, even if the driver byte is 0x00', async () => {
    const decoded = await decodeDbf(makeDbf(0x00, [NAME], [['Ada'], ['Grace']]), makeCtx('ascii.dbf'));
    expect(decoded.losses).toEqual([]);
    expect(decoded.fidelity).toBe('full');
    expect(decoded.facts.codePage).toBe('CP437 (assumed)');
  });

  it('says the code page was guessed when driver 0x00 meets accented bytes', async () => {
    const decoded = await decodeDbf(makeDbf(0x00, [NAME], [[[0x43, 0x61, 0x66, 0x82]]]), makeCtx('guess.dbf'));
    expect(cellOf(decoded.payload.cells, 2, 1)?.value).toBe('Café');
    expect(decoded.fidelity).toBe('partial');
    expect(decoded.losses[0]).toContain('does not record its code page (language driver byte 0x00)');
  });

  it('names an unsupported language driver instead of a fixed one', async () => {
    const decoded = await decodeDbf(makeDbf(0x65, [NAME], [[[0x41, 0xe9]]]), makeCtx('cp866.dbf'));
    expect(decoded.losses[0]).toContain('language driver 0x65 names a code page this reader does not support');
    expect(decoded.losses.join(' ')).not.toContain('0x03');
  });

  it('reads driver 0x03 as CP1252, matching the WHATWG windows-1252 index', async () => {
    // WHATWG Encoding, index-windows-1252, pointers 0..31 (bytes 0x80..0x9F); 0xA0..0xFF equal Latin-1.
    // A fixed table, not the platform decoder: Node 20's TextDecoder('windows-1252') decodes 0x80..0x9F as
    // Latin-1 C1 controls (0x80 -> U+0080), unlike Node 22+ and every browser.
    const WHATWG_C1 = [
      0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
      0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
    ];
    const expected = (byte: number): string => String.fromCodePoint(byte < 0xa0 ? WHATWG_C1[byte - 0x80]! : byte);
    const platform = new TextDecoder('windows-1252');
    if (platform.decode(new Uint8Array([0x80])) === '€') {
      // A conformant platform decoder must agree with the table (checks the table itself).
      for (let b = 0x80; b <= 0xff; b += 1) expect(platform.decode(new Uint8Array([b]))).toBe(expected(b));
    }
    const undefinedBytes = new Set([0x81, 0x8d, 0x8f, 0x90, 0x9d]);
    const high = Array.from({ length: 128 }, (_, i) => 0x80 + i).filter((b) => !undefinedBytes.has(b) && b !== 0xa0 && b !== 0xad);
    const fields = high.map((_, i) => ({ name: `F${i}`, type: 'C', length: 1 }));
    const decoded = await decodeDbf(makeDbf(0x03, fields, [high.map((b) => [b])]), makeCtx('cp1252.dbf'));
    for (const [i, byte] of high.entries()) {
      expect(cellOf(decoded.payload.cells, 2, i + 1)?.value, `byte 0x${byte.toString(16)}`).toBe(expected(byte));
    }
    expect(decoded.losses).toEqual([]);
    expect(decoded.facts.codePage).toBe('CP1252');
  });

  it('reads dos-names.dbf (driver 0x01) as CP437 with no code-page loss', async () => {
    const decoded = await decodeDbf(DOS_NAMES_DBF, makeCtx('dos-names.dbf'));
    expect(String(cellOf(decoded.payload.cells, 2, 1)?.value)).toContain('é');
    expect(decoded.losses.join(' ')).not.toMatch(/code page/);
    expect(decoded.facts.codePage).toBe('CP437');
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
