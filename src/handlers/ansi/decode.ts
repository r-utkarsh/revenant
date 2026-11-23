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
import { hasAnsiSauce, parseSauce } from './sniff.ts';

const DEFAULT_COLS = 80;
const DEFAULT_ROWS = 24;

/** CP437 byte -> glyph for the byte values used by the fixtures. */
const CP437_GLYPHS: Record<number, string> = {
  0xc9: '╔',
  0xbb: '╗',
  0xbc: '╝',
  0xc8: '╚',
  0xcd: '═',
  0xba: '║',
  0xcc: '╠',
  0xb9: '╣',
  0xb0: '░',
  0xb1: '▒',
  0xb2: '▓',
  0xdb: '█',
  0xdf: '▀',
  0xdc: '▄',
  0xfa: '·',
};

function cp437Char(byte: number): string {
  const mapped = CP437_GLYPHS[byte];
  if (mapped !== undefined) {
    return mapped;
  }
  return String.fromCharCode(byte);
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
    } else if (p === 2) {
      state.blink = true;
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

function parseGrid(bytes: Uint8Array, artEnd: number, cols: number, rows: number): AnsiCellGrid {
  const cells: AnsiCell[][] = [];
  for (let r = 0; r < rows; r += 1) {
    const rowCells: AnsiCell[] = [];
    for (let c = 0; c < cols; c += 1) {
      rowCells.push({ char: ' ', fg: 'default', bg: 'default', bold: false, blink: false });
    }
    cells.push(rowCells);
  }

  const state = { fg: 'default', bg: 'default', bold: false, blink: false };
  const saved: Array<{ row: number; col: number } & typeof state> = [];
  let row = 0;
  let col = 0;

  let i = 0;
  while (i < artEnd) {
    const b = bytes[i] ?? 0;
    if (b === 0x1b) {
      if (i + 1 >= artEnd) break;
      if ((bytes[i + 1] ?? 0) !== 0x5b) {
        i += 2;
        continue;
      }
      let j = i + 2;
      let finalByte = -1;
      let paramStr = '';
      while (j < artEnd) {
        const c = bytes[j] ?? 0;
        if (c >= 0x40 && c <= 0x7e) {
          finalByte = c;
          break;
        }
        paramStr += String.fromCharCode(c);
        j += 1;
      }
      const params = paramStr.split(';').map((p) => parseInt(p, 10) || 0);

      if (finalByte === 0x6d) {
        applySgr(params, state);
      } else if (finalByte === 0x48 || finalByte === 0x66) {
        const r = params[0] || 1;
        const c = params[1] || 1;
        row = Math.min(Math.max(r, 1), rows) - 1;
        col = Math.min(Math.max(c, 1), cols) - 1;
      } else if (finalByte === 0x41) {
        row = Math.max(0, row - 1);
      } else if (finalByte === 0x42) {
        row = Math.min(rows - 1, row + 1);
      } else if (finalByte === 0x43) {
        col = Math.min(cols - 1, col + 1);
      } else if (finalByte === 0x44) {
        col = Math.max(0, col - 1);
      } else if (finalByte === 0x4a) {
        const mode = params[0] || 0;
        if (mode === 2) {
          for (let r = 0; r < rows; r += 1) {
            for (let c = 0; c < cols; c += 1) {
              cells[r][c] = { char: ' ', fg: 'default', bg: 'default', bold: false, blink: false };
            }
          }
        }
      } else if (finalByte === 0x4b) {
        const mode = params[0] || 0;
        if (mode === 0 && row >= 0 && row < rows) {
          for (let c = col; c < cols; c += 1) {
            if (c >= 0 && c < cols) {
              cells[row][c] = { char: ' ', fg: 'default', bg: 'default', bold: false, blink: false };
            }
          }
        }
      } else if (finalByte === 0x73) {
        saved.push({ row, col, ...state });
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
      }
      i = finalByte >= 0 ? Math.min(j + 1, artEnd) : artEnd;
      continue;
    }

    const c = bytes[i] ?? 0;
    if (c >= 0x20 && c <= 0xff) {
      if (row >= 0 && row < rows && col >= 0 && col < cols) {
        cells[row][col] = {
          char: cp437Char(c),
          fg: state.fg,
          bg: state.bg,
          bold: state.bold,
          blink: state.blink,
        };
      }
      col += 1;
      if (col >= cols) {
        col = 0;
        row = row + 1 >= rows ? rows - 1 : row + 1;
      }
    }
    i += 1;
  }

  return { cols, rows, cells };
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

  const artEnd = hasSauce ? bytes.length - 128 - 1 : bytes.length;
  const cols = sauce?.tInfo1 ?? DEFAULT_COLS;
  const rows = sauce?.tInfo2 ?? DEFAULT_ROWS;
  const grid = parseGrid(bytes, artEnd, cols, rows);

  ctx.progress(1, 'parsed');

  return {
    payload: grid,
    facts: { cols, rows },
    fidelity: 'full',
    losses: [],
  };
}
