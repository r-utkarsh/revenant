/**
 * @file        src/handlers/ansi/decode.ts
 * @purpose     ANSI/BBS art decode: strip the SAUCE record + EOF marker, parse the
 *              ECMA-48 subset into a cell grid for the handler View.
 * @layer       handler (consumes the frozen src/core contract; handlers never edit core)
 * @keyFunctions
 *   - decodeAnsi(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<AnsiCellGrid>>
 * @invariants  Clean text-mode art resolves with fidelity 'full'; SAUCE structure errors
 *              throw RevenantError('CORRUPT'); abort throws RevenantError('ABORTED').
 * @security    Never throws a non-RevenantError; honours ctx.signal; filename sanitised by core.
 * @tests       src/handlers/ansi/decode.test.ts
 * @spec        handler-ansi spec (REQ-AN-4), blueprint §8.4, §18
 */

import { RevenantError } from '../../core/types.ts';
import type { DecodeContext, Decoded, FileProbe } from '../../core/types.ts';
import { sanitiseString } from '../../core/sanitise.ts';
import { hasAnsiSauce, parseSauce } from './sniff.ts';

const DEFAULT_COLS = 80;
const DEFAULT_ROWS = 24;
/** Security caps (contract rule 1). */
export const MAX_ROWS = 100_000;
export const MAX_COLS = 1_000;
/** Each cell is a JS object, so this bounds memory (~12,500 rows at 80 columns). */
export const MAX_CELLS = 1_000_000;
export const MAX_ESCAPE_BYTES = 4096;

/** Full CP437 upper half (0x80..0xFF). */
const CP437_HIGH =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐' +
  '└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00A0';

function cp437Char(byte: number): string {
  return byte < 0x80 ? String.fromCharCode(byte) : (CP437_HIGH[byte - 0x80] ?? '?');
}

export interface AnsiCell {
  char: string;
  fg: string;
  bg: string;
  bold: boolean;
  blink: boolean;
}

export interface AnsiCellGrid {
  cols: number;
  rows: number;
  cells: AnsiCell[][];
}

function toProbe(bytes: Uint8Array, name: string): FileProbe {
  const size = bytes.length;
  const headEnd = Math.min(size, 4096);
  const tailStart = Math.max(0, size - 4096);
  return {
    name,
    size,
    head: bytes.subarray(0, headEnd),
    tail: bytes.subarray(tailStart, size),
  };
}

function applySgr(
  params: number[],
  state: { fg: string; bg: string; bold: boolean; blink: boolean },
): void {
  for (const p of params) {
    if (p === 0) {
      state.fg = 'default';
      state.bg = 'default';
      state.bold = false;
      state.blink = false;
    } else if (p === 1) {
      state.bold = true;
    } else if (p === 5) {
      state.blink = true;
    } else if (p === 22) {
      state.bold = false;
    } else if (p === 25) {
      state.blink = false;
    } else if (p === 39) {
      state.fg = 'default';
    } else if (p === 49) {
      state.bg = 'default';
    } else if (p >= 30 && p <= 37) {
      state.fg = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'][p - 30];
    } else if (p >= 40 && p <= 47) {
      state.bg = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'][p - 40];
    } else if (p >= 90 && p <= 97) {
      state.fg = `bright ${['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'][p - 90]}`;
    } else if (p >= 100 && p <= 107) {
      state.bg = `bright ${['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'][p - 100]}`;
    }
  }
}

const blankCell = (): AnsiCell => ({ char: ' ', fg: 'default', bg: 'default', bold: false, blink: false });
const MAX_SAVED_CURSORS = 64;
const YIELD_EVERY_BYTES = 65536;

function checkAbort(ctx: DecodeContext): void {
  if (ctx.signal.aborted) {
    throw new RevenantError('ABORTED', 'Decode aborted');
  }
}

/** Yields to the event loop so a worker can receive its abort message mid-decode. */
const yieldToEventLoop = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function parseGrid(
  bytes: Uint8Array,
  artEnd: number,
  cols: number,
  initialRows: number,
  ctx: DecodeContext,
): Promise<{ grid: AnsiCellGrid; unsupported: Set<string>; skippedControls: number }> {
  const cells: AnsiCell[][] = [];
  const unsupported = new Set<string>();
  let skippedControls = 0;
  const makeRow = (): AnsiCell[] => Array.from({ length: cols }, blankCell);
  /** Grows the grid so `r` is addressable; throws TOO_LARGE past the row and cell caps. */
  const ensureRow = (r: number): void => {
    if (r >= MAX_ROWS || (r + 1) * cols > MAX_CELLS) {
      throw new RevenantError('TOO_LARGE', `ANSI art exceeds the ${MAX_ROWS}-row or ${MAX_CELLS}-cell limit`);
    }
    while (cells.length <= r) cells.push(makeRow());
  };
  ensureRow(initialRows - 1);

  const state = { fg: 'default', bg: 'default', bold: false, blink: false };
  const saved: Array<{ row: number; col: number } & typeof state> = [];
  let row = 0;
  let col = 0;
  let nextYield = YIELD_EVERY_BYTES;

  let i = 0;
  while (i < artEnd) {
    if (i >= nextYield) {
      nextYield = i + YIELD_EVERY_BYTES;
      await yieldToEventLoop();
      checkAbort(ctx);
      ctx.progress(i / artEnd, 'parsing');
    }
    const b = bytes[i] ?? 0;
    if (b === 0x1a) break; // DOS EOF marker: art ends here
    if (b === 0x1b) {
      if (i + 1 >= artEnd) break;
      if ((bytes[i + 1] ?? 0) !== 0x5b) {
        i += 2;
        continue;
      }
      let j = i + 2;
      let finalByte = -1;
      while (j < artEnd) {
        const c = bytes[j] ?? 0;
        if (c >= 0x40 && c <= 0x7e) {
          finalByte = c;
          break;
        }
        if (j - i > MAX_ESCAPE_BYTES) {
          throw new RevenantError('TOO_LARGE', `ANSI escape sequence longer than ${MAX_ESCAPE_BYTES} bytes`);
        }
        j += 1;
      }
      let paramStr = '';
      for (let k = i + 2; k < j; k += 1) paramStr += String.fromCharCode(bytes[k] ?? 0);
      const params = paramStr.split(';').map((p) => Math.min(parseInt(p, 10) || 0, MAX_ROWS));
      const count = Math.max(1, params[0] || 1);

      if (finalByte === 0x6d) {
        applySgr(params, state);
      } else if (finalByte === 0x48 || finalByte === 0x66) {
        row = Math.max(params[0] || 1, 1) - 1;
        col = Math.min(Math.max(params[1] || 1, 1), cols) - 1;
        ensureRow(row);
      } else if (finalByte === 0x41) {
        row = Math.max(0, row - count);
      } else if (finalByte === 0x42) {
        row += count;
        ensureRow(row);
      } else if (finalByte === 0x43) {
        col = Math.min(cols - 1, col + count);
      } else if (finalByte === 0x44) {
        col = Math.max(0, col - count);
      } else if (finalByte === 0x4a) {
        if ((params[0] || 0) === 2) {
          for (let r = 0; r < cells.length; r += 1) cells[r] = makeRow();
          row = 0;
          col = 0;
        }
      } else if (finalByte === 0x4b) {
        if ((params[0] || 0) === 0) {
          for (let c = col; c < cols; c += 1) cells[row]![c] = blankCell();
        }
      } else if (finalByte === 0x73) {
        if (saved.length < MAX_SAVED_CURSORS) saved.push({ row, col, ...state });
      } else if (finalByte === 0x75) {
        const s = saved.pop();
        if (s) {
          row = s.row;
          col = s.col;
          state.fg = s.fg;
          state.bg = s.bg;
          state.bold = s.bold;
          state.blink = s.blink;
        }
      } else if (finalByte >= 0) {
        unsupported.add(String.fromCharCode(finalByte));
      }
      i = finalByte >= 0 ? Math.min(j + 1, artEnd) : artEnd;
      continue;
    }

    if (b === 0x0d) {
      col = 0;
    } else if (b === 0x0a) {
      row += 1;
      ensureRow(row);
    } else if (b >= 0x20) {
      // Deferred wrap: a full-width line does not create an empty row by itself.
      if (col >= cols) {
        col = 0;
        row += 1;
        ensureRow(row);
      }
      cells[row]![col] = {
        char: cp437Char(b),
        fg: state.fg,
        bg: state.bg,
        bold: state.bold,
        blink: state.blink,
      };
      col += 1;
    } else if (b !== 0x09 && b !== 0x00) {
      skippedControls += 1;
    }
    i += 1;
  }

  return { grid: { cols, rows: cells.length, cells }, unsupported, skippedControls };
}

/** Bytes occupied by the SAUCE record plus its optional COMNT block (5 + 64 per line). */
function sauceTrailerLength(bytes: Uint8Array): number {
  const commentLines = bytes[bytes.length - 128 + 104] ?? 0;
  const commentStart = bytes.length - 128 - 5 - commentLines * 64;
  if (commentLines > 0 && commentStart >= 0) {
    const tag = String.fromCharCode(...bytes.subarray(commentStart, commentStart + 5));
    if (tag === 'COMNT') return 128 + 5 + commentLines * 64;
  }
  return 128;
}

/**
 * Decodes ANSI art bytes into a cell grid. Strips the SAUCE record and the trailing
 * EOF marker before parsing. Throws RevenantError('CORRUPT') when a SAUCE record is
 * present but structurally invalid; throws RevenantError('ABORTED') when aborted.
 */
export async function decodeAnsi(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<AnsiCellGrid>> {
  if (ctx.signal.aborted) {
    throw new RevenantError('ABORTED', 'Decode aborted');
  }

  const probe = toProbe(bytes, ctx.filename);
  const hasSauce = hasAnsiSauce(probe);
  const sauce = hasSauce ? parseSauce(probe) : null;
  if (hasSauce && !sauce) {
    throw new RevenantError('CORRUPT', 'SAUCE record structure is invalid');
  }

  const artEnd = hasSauce ? bytes.length - sauceTrailerLength(bytes) : bytes.length;
  // SAUCE 0 means "use the default"; anything above the caps is refused before allocation.
  const cols = sauce?.tInfo1 || DEFAULT_COLS;
  const rows = Math.max(1, sauce?.tInfo2 || DEFAULT_ROWS);
  if (cols > MAX_COLS || rows > MAX_ROWS || cols * rows > MAX_CELLS) {
    throw new RevenantError('TOO_LARGE', `SAUCE declares ${cols}x${rows}, above the ANSI size limit`);
  }
  const { grid, unsupported, skippedControls } = await parseGrid(bytes, artEnd, cols, rows, ctx);

  ctx.progress(1, 'parsed');

  const losses: string[] = [];
  if (unsupported.size > 0) {
    losses.push(`escape sequences ignored: ${[...unsupported].sort().join(' ')}`);
  }
  if (skippedControls > 0) {
    losses.push(`${skippedControls} control byte(s) not drawn (CP437 glyphs 0x01-0x1F are not mapped)`);
  }

  // SAUCE strings come from the file: control and bidi characters stripped, length capped (rule 7).
  const sauceFacts: Record<string, string> = {};
  if (sauce) {
    for (const [key, value] of [
      ['sauceTitle', sauce.title],
      ['sauceAuthor', sauce.author],
      ['sauceGroup', sauce.group],
    ] as const) {
      const clean = sanitiseString(value.trim(), 64);
      if (clean.length > 0) sauceFacts[key] = clean;
    }
  }

  return {
    payload: grid,
    facts: { cols: grid.cols, rows: grid.rows, characterSet: 'CP437', ...sauceFacts },
    fidelity: losses.length > 0 ? 'partial' : 'full',
    losses,
  };
}
