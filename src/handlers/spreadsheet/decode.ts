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
import { sanitiseString } from '../../core/sanitise.ts';

/** Security caps (contract rule 1): grid area, plus per-axis limits matching modern spreadsheets. */
export const MAX_CELLS = 1_000_000;
export const MAX_ROWS = 1_048_576;
export const MAX_COLS = 16_384;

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

/** CP437 text up to the first NUL, with control and bidi characters stripped (rule 7). */
function decodeDbfText(raw: Uint8Array): string {
  let out = '';
  for (const byte of raw) {
    if (byte === 0) {
      break;
    }
    out += byte < 0x80 ? String.fromCharCode(byte) : (CP437_HIGH[byte - 0x80] ?? '?');
  }
  return sanitiseString(out);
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

/** Splits a SYLK record on ';', where ';;' is an escaped literal semicolon. */
function splitSylkFields(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === ';') {
      if (line[i + 1] === ';') {
        current += ';';
        i += 1;
      } else {
        fields.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

/** Parses a positive integer field such as "12" (Y12 / X3); null when absent or invalid. */
function parseIndex(raw: string): number | null {
  if (!/^\d{1,9}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 ? n : null;
}

/** Keeps at most MAX_CELLS of grid area by dropping trailing rows; reports what was dropped. */
function capGridArea(cells: Cell[], maxRow: number, maxCol: number, losses: string[]): Grid {
  if (maxRow * maxCol <= MAX_CELLS) {
    return { rows: maxRow, cols: maxCol, cells };
  }
  const keepRows = Math.max(1, Math.floor(MAX_CELLS / Math.max(1, maxCol)));
  losses.push(`grid truncated to the first ${keepRows} rows (limit ${MAX_CELLS} cells)`);
  return { rows: keepRows, cols: maxCol, cells: cells.filter((c) => c.row <= keepRows) };
}

export async function decodeSlk(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<Grid>> {
  if (ctx.signal.aborted) {
    throw new RevenantError('ABORTED', 'decode aborted before start');
  }

  const text = new TextDecoder().decode(bytes);
  const lines = text.split(/\r?\n/);

  const cells: Cell[] = [];
  const losses: string[] = ['formatting dropped'];
  let maxRow = 0;
  let maxCol = 0;
  let curRow = 1;
  let curCol = 1;
  let formulas = 0;
  let outOfRange = 0;

  for (let i = 0; i < lines.length; i += 1) {
    if (i % 1024 === 0 && ctx.signal.aborted) {
      throw new RevenantError('ABORTED', 'decode aborted during parse');
    }

    const line = lines[i] ?? '';
    const isCell = line.startsWith('C;');
    if (!isCell && !line.startsWith('F;')) {
      continue;
    }

    // Field order is free; X and Y carry over from the previous record when omitted.
    let value: string | null = null;
    for (const field of splitSylkFields(line).slice(1)) {
      const tag = field[0];
      const rest = field.slice(1);
      if (tag === 'Y') curRow = parseIndex(rest) ?? curRow;
      else if (tag === 'X') curCol = parseIndex(rest) ?? curCol;
      else if (tag === 'K' && isCell) value = rest;
      else if (tag === 'E' && isCell) formulas += 1;
    }
    if (!isCell || value === null) {
      continue;
    }
    if (curRow > MAX_ROWS || curCol > MAX_COLS) {
      outOfRange += 1;
      continue;
    }

    const parsed = parseValue(value);
    const cellValue = typeof parsed.value === 'string' ? sanitiseString(parsed.value) : parsed.value;
    cells.push({ row: curRow, col: curCol, value: cellValue, type: parsed.type });
    maxRow = Math.max(maxRow, curRow);
    maxCol = Math.max(maxCol, curCol);
    if (cells.length > MAX_CELLS) {
      throw new RevenantError('TOO_LARGE', `SYLK file has more than ${MAX_CELLS} cells`);
    }

    if (cells.length % 1024 === 0) {
      ctx.progress(i / lines.length, `parsed ${cells.length} cells`);
    }
  }

  if (cells.length === 0) {
    throw new RevenantError('CORRUPT', 'no cell records found in SLK stream');
  }
  if (formulas > 0) {
    losses.unshift(`${formulas} formula(s) not evaluated; cached values shown`);
  }
  if (outOfRange > 0) {
    losses.push(`${outOfRange} cell(s) outside ${MAX_ROWS} rows x ${MAX_COLS} columns skipped`);
  }
  const grid = capGridArea(cells, maxRow, maxCol, losses);

  ctx.progress(1, `decoded ${grid.cells.length} cells`);
  return {
    payload: grid,
    facts: { cells: grid.cells.length },
    fidelity: formulas > 0 || outOfRange > 0 || grid.cells.length < cells.length ? 'partial' : 'full',
    losses,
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
    const length = bytes[pos + 16] ?? 0;
    // Zero-length descriptors take no record bytes; unnamed ones still do, so keep them in layout.
    if (length > 0) {
      const name = decodeDbfText(bytes.subarray(pos, pos + 11)).trim() || `FIELD${fields.length + 1}`;
      const type = String.fromCharCode(bytes[pos + 11] ?? 0);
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
  if (fields.reduce((sum, f) => sum + f.length, 1) > recordSize) {
    throw new RevenantError('CORRUPT', 'DBF field lengths exceed the record size');
  }

  const cells: Cell[] = [];
  fields.forEach((field, index) => {
    cells.push({ row: 1, col: index + 1, value: field.name, type: 's' });
  });

  const losses: string[] = ['code page assumed CP437; language driver byte 0x03 means CP1252 in dBASE'];
  // Records kept so the grid (header row + records) stays within MAX_CELLS.
  const maxRecords = Math.max(0, Math.floor(MAX_CELLS / fields.length) - 1);
  const presentRecords = Math.floor(Math.max(0, bytes.length - headerSize) / recordSize);
  const readable = Math.min(recordCount, presentRecords);
  const recordLimit = Math.min(readable, maxRecords);
  if (readable < recordCount) {
    losses.push(`file is truncated: header declares ${recordCount} records, ${readable} present`);
  }
  if (recordLimit < readable) {
    losses.push(`only the first ${recordLimit} records are shown (limit ${MAX_CELLS} cells)`);
  }
  let caret = headerSize;
  let deleted = 0;

  for (let record = 0; record < recordLimit; record += 1) {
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

  if (deleted > 0) {
    losses.push(`${deleted} deleted record(s) skipped`);
  }

  ctx.progress(1, `decoded ${fields.length} fields, ${recordLimit} records`);
  return {
    payload: { rows: recordLimit + 1, cols: fields.length, cells },
    facts: { fields: fields.length, records: recordLimit },
    fidelity: recordLimit < recordCount ? 'partial' : 'full',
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
