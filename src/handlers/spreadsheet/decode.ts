/**
 * @file        src/handlers/spreadsheet/decode.ts
 * @purpose     Spreadsheet decode: parses SYLK (SLK) text and dBASE III (DBF) binary into a
 *              cell-grid payload with progress signalling and abort support.
 * @layer       handlers/spreadsheet (pure: no I/O, honours ctx.signal, never swallows errors)
 * @keyFunctions
 *   - decodeSlk(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<Grid>>
 *   - decodeDbf(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<Grid>>
 *   - decodeSpreadsheet(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<Grid>>
 * @invariants  Honours ctx.signal; calls ctx.progress; throws RevenantError('CORRUPT') on
 *              malformed input; RevenantError('ABORTED') on abort.
 * @security    Structured-clone friendly payload; no network, no global state.
 * @tests       src/handlers/spreadsheet/decode.test.ts
 * @spec        handler-spreadsheet spec (REQ-SS-5), blueprint §8.2, §18
 */

import type { DecodeContext, Decoded } from '../../core/types.ts';
import { RevenantError } from '../../core/types.ts';

export interface Cell {
  row: number;
  col: number;
  value: string | number;
  type: 's' | 'n';
}

export interface Grid {
  rows: number;
  cols: number;
  cells: Cell[];
}

/** CP437 upper half (0x80..0xFF) so dBASE text keeps its DOS glyphs. */
const CP437_HIGH =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐' +
  '└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00A0';

function decodeDbfText(raw: Uint8Array): string {
  let out = '';
  for (const byte of raw) {
    if (byte === 0) {
      continue;
    }
    out += byte < 0x80 ? String.fromCharCode(byte) : (CP437_HIGH[byte - 0x80] ?? '?');
  }
  return out;
}

function u16le(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function u32le(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

function parseValue(raw: string): { value: string | number; type: 's' | 'n' } {
  if (raw.startsWith('"')) {
    const end = raw.indexOf('"', 1);
    const value = end === -1 ? raw.slice(1) : raw.slice(1, end);
    return { value, type: 's' };
  }
  const num = Number(raw);
  if (!Number.isNaN(num)) {
    return { value: num, type: 'n' };
  }
  return { value: raw, type: 's' };
}

export async function decodeSlk(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<Grid>> {
  if (ctx.signal.aborted) {
    throw new RevenantError('ABORTED', 'decode aborted before start');
  }

  const text = new TextDecoder().decode(bytes);
  const lines = text.split(/\r?\n/);

  const cells: Cell[] = [];
  let maxRow = 0;
  let maxCol = 0;
  let cellCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    if (ctx.signal.aborted) {
      throw new RevenantError('ABORTED', 'decode aborted during parse');
    }

    const line = lines[i];
    if (!line.startsWith('C;')) {
      continue;
    }

    // C;Y<row>;X<col>;K<value>
    const parts = line.split(';');
    if (parts.length < 4) {
      continue;
    }

    const rowMatch = parts[1].match(/^Y(\d+)$/);
    const colMatch = parts[2].match(/^X(\d+)$/);
    if (!rowMatch || !colMatch) {
      continue;
    }

    const row = Number(rowMatch[1]);
    const col = Number(colMatch[1]);
    const rawValue = parts.slice(3).join(';');
    if (!rawValue.startsWith('K')) {
      continue;
    }

    const valueRaw = rawValue.slice(1);
    const { value, type } = parseValue(valueRaw);

    cells.push({ row, col, value, type });
    maxRow = Math.max(maxRow, row);
    maxCol = Math.max(maxCol, col);
    cellCount += 1;

    if (cellCount % 50 === 0) {
      ctx.progress(i / lines.length, `parsed ${cellCount} cells`);
    }
  }

  if (cells.length === 0) {
    throw new RevenantError('CORRUPT', 'no cell records found in SLK stream');
  }

  ctx.progress(1, `decoded ${cells.length} cells`);
  return {
    payload: { rows: maxRow, cols: maxCol, cells },
    facts: { cells: cells.length },
    fidelity: 'full',
    losses: ['formulas not evaluated', 'formatting dropped'],
  };
}

/** dBASE III header field descriptor (32 bytes each in the header). */
interface DbfField {
  name: string;
  type: string;
  length: number;
}

const DBF_VERSION_DBASE_III = 0x03;
const DBF_HEADER_TERMINATOR = 0x0d;
const DBF_DELETED_FLAG = 0x2a;

export async function decodeDbf(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<Grid>> {
  if (ctx.signal.aborted) {
    throw new RevenantError('ABORTED', 'decode aborted before start');
  }
  if (bytes.length < 32) {
    throw new RevenantError('CORRUPT', 'DBF header truncated');
  }
  if (bytes[0] !== DBF_VERSION_DBASE_III) {
    throw new RevenantError('CORRUPT', 'unsupported DBF version byte');
  }

  const recordCount = u32le(bytes, 4);
  const headerSize = u16le(bytes, 8);
  const recordSize = u16le(bytes, 10);
  if (headerSize < 33 || headerSize > bytes.length) {
    throw new RevenantError('CORRUPT', 'DBF header size out of range');
  }
  if (recordSize < 1) {
    throw new RevenantError('CORRUPT', 'DBF record size out of range');
  }

  const fields: DbfField[] = [];
  let pos = 32;
  while (pos + 32 <= headerSize && bytes[pos] !== DBF_HEADER_TERMINATOR) {
    const name = decodeDbfText(bytes.subarray(pos, pos + 11)).trim();
    const type = String.fromCharCode(bytes[pos + 11] ?? 0);
    const length = bytes[pos + 16] ?? 0;
    if (name.length > 0 && length > 0) {
      fields.push({ name, type, length });
    }
    pos += 32;
  }
  if (bytes[pos] !== DBF_HEADER_TERMINATOR) {
    throw new RevenantError('CORRUPT', 'DBF header terminator missing');
  }
  if (fields.length === 0) {
    throw new RevenantError('CORRUPT', 'DBF has no field descriptors');
  }

  const cells: Cell[] = [];
  fields.forEach((field, index) => {
    cells.push({ row: 1, col: index + 1, value: field.name, type: 's' });
  });

  const dataEnd = Math.min(bytes.length, headerSize + recordCount * recordSize);
  let caret = headerSize;
  let deleted = 0;

  for (let record = 0; record < recordCount && caret + recordSize <= dataEnd; record += 1) {
    if (ctx.signal.aborted) {
      throw new RevenantError('ABORTED', 'decode aborted during parse');
    }

    const flag = bytes[caret];
    if (flag !== DBF_DELETED_FLAG) {
      let offset = caret + 1;
      fields.forEach((field, index) => {
        const raw = bytes.subarray(offset, offset + field.length);
        offset += field.length;
        const text = decodeDbfText(raw).trim();
        if (text.length === 0) {
          return;
        }
        const isNumeric = field.type === 'N' || field.type === 'F';
        const num = Number(text);
        if (isNumeric && !Number.isNaN(num)) {
          cells.push({ row: record + 2, col: index + 1, value: num, type: 'n' });
        } else {
          cells.push({ row: record + 2, col: index + 1, value: text, type: 's' });
        }
      });
    } else {
      deleted += 1;
    }

    caret += recordSize;
    if (record % 100 === 0) {
      ctx.progress(record / Math.max(recordCount, 1), `parsed record ${record + 1}`);
    }
  }

  const losses: string[] = ['code page assumed CP437; language driver byte 0x03 means CP1252 in dBASE'];
  if (deleted > 0) {
    losses.push(`${deleted} deleted record(s) skipped`);
  }

  ctx.progress(1, `decoded ${fields.length} fields, ${recordCount} records`);
  return {
    payload: { rows: recordCount + 1, cols: fields.length, cells },
    facts: { fields: fields.length, records: recordCount },
    fidelity: 'full',
    losses,
  };
}

/** Dispatches to the SLK or DBF decoder based on the head signature; CORRUPT otherwise. */
export async function decodeSpreadsheet(
  bytes: Uint8Array,
  ctx: DecodeContext,
): Promise<Decoded<Grid>> {
  const head = bytes.subarray(0, 4);
  const isSlk =
    head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x3b && head[3] === 0x50; // 'ID;P'
  if (isSlk) {
    return decodeSlk(bytes, ctx);
  }
  if (bytes.length > 0 && bytes[0] === DBF_VERSION_DBASE_III) {
    return decodeDbf(bytes, ctx);
  }
  throw new RevenantError('CORRUPT', 'unrecognised spreadsheet signature');
}
