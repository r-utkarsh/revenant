/**
 * @file        src/handlers/ansi/render.ts
 * @purpose     Deterministic pixel renderer for the ANSI cell grid: VGA palette, 8x16 cells drawn from
 *              the bundled 8x8 bitmap font (each font row doubled), shared by the View and the PNG export.
 * @layer       handler (pure: no DOM, no I/O; same grid and options give the same bytes in any browser)
 * @keyFunctions
 *   - renderGrid(grid, opts?): RenderedGrid
 *   - colourOf(name, bold, isForeground): [r, g, b]
 * @invariants  Width = cols * 8, height = rows * 16. Bold makes the foreground bright, as on a DOS
 *              console. iCE mode turns blink into a bright background instead of blinking text.
 * @security    Rejects grids above MAX_RENDER_PIXELS before allocating (security contract rule 1).
 * @tests       src/handlers/ansi/render.test.ts
 */
import { RevenantError } from '../../core/types.ts';
import type { AnsiCellGrid } from './decode.ts';
import { glyphRows } from './font8x8.ts';

export const CELL_W = 8;
export const CELL_H = 16;
/** Same 64 Mpx ceiling as the image handler. */
export const MAX_RENDER_PIXELS = 64 * 1024 * 1024;

type Rgb = readonly [number, number, number];

/** Standard 16-colour VGA text-mode palette. */
const BASE: Record<string, Rgb> = {
  black: [0, 0, 0],
  red: [170, 0, 0],
  green: [0, 170, 0],
  yellow: [170, 85, 0], // VGA "brown"; becomes yellow when bright
  blue: [0, 0, 170],
  magenta: [170, 0, 170],
  cyan: [0, 170, 170],
  white: [170, 170, 170],
};
const BRIGHT: Record<string, Rgb> = {
  black: [85, 85, 85],
  red: [255, 85, 85],
  green: [85, 255, 85],
  yellow: [255, 255, 85],
  blue: [85, 85, 255],
  magenta: [255, 85, 255],
  cyan: [85, 255, 255],
  white: [255, 255, 255],
};

/**
 * Maps a decoder colour name ('red', 'bright red', 'default') to RGB. The default foreground is light
 * grey and the default background is black, as on a DOS console.
 */
export function colourOf(name: string, bright: boolean, isForeground: boolean): Rgb {
  let base = name;
  let lit = bright;
  if (base.startsWith('bright ')) {
    base = base.slice('bright '.length);
    lit = true;
  }
  if (base === 'default') base = isForeground ? 'white' : 'black';
  return (lit ? BRIGHT : BASE)[base] ?? BASE.black!;
}

export interface RenderOptions {
  /** iCE colours: blink means bright background (no blinking). */
  ice?: boolean;
  /** Draw blinking cells in their "off" phase (text hidden). Ignored when ice is on. */
  blinkOff?: boolean;
}

export interface RenderedGrid {
  width: number;
  height: number;
  /** RGBA, row-major, top-left origin. */
  data: Uint8ClampedArray<ArrayBuffer>;
  /** True when at least one visible cell blinks (the View only animates when needed). */
  hasBlink: boolean;
}

/** Renders the whole grid to RGBA pixels. Throws TOO_LARGE above MAX_RENDER_PIXELS. */
export function renderGrid(grid: AnsiCellGrid, opts: RenderOptions = {}): RenderedGrid {
  const width = grid.cols * CELL_W;
  const height = grid.rows * CELL_H;
  if (!Number.isSafeInteger(width * height) || width * height > MAX_RENDER_PIXELS) {
    throw new RevenantError('TOO_LARGE', `ANSI art is too large to render (${grid.cols}x${grid.rows} cells)`);
  }
  const data = new Uint8ClampedArray(width * height * 4);
  const ice = opts.ice ?? false;
  let hasBlink = false;

  for (let r = 0; r < grid.rows; r += 1) {
    const row = grid.cells[r];
    for (let c = 0; c < grid.cols; c += 1) {
      const cell = row?.[c];
      const blink = cell?.blink ?? false;
      const fg = colourOf(cell?.fg ?? 'default', cell?.bold ?? false, true);
      const bg = colourOf(cell?.bg ?? 'default', ice && blink, false);
      const ch = cell?.char ?? ' ';
      if (blink && ch !== ' ') hasBlink = true;
      const hidden = blink && !ice && (opts.blinkOff ?? false);
      const glyph = glyphRows(hidden ? ' ' : ch);
      for (let gy = 0; gy < CELL_H; gy += 1) {
        const bits = glyph[gy >> 1]!; // 8x8 font, each row doubled: VGA-like 8x16 cells
        let p = ((r * CELL_H + gy) * width + c * CELL_W) * 4;
        for (let gx = 0; gx < CELL_W; gx += 1) {
          const colour = (bits >> gx) & 1 ? fg : bg;
          data[p] = colour[0];
          data[p + 1] = colour[1];
          data[p + 2] = colour[2];
          data[p + 3] = 255;
          p += 4;
        }
      }
    }
  }
  return { width, height, data, hasBlink };
}
