/**
 * @file        src/handlers/ansi/View.tsx
 * @purpose     Canvas renderer for the decoded ANSI cell grid (VGA-style bitmap font, iCE + CRT toggles).
 * @layer       handler (React for the DOM view only; decode stays pure)
 * @keyFunctions
 *   - paintGrid(ctx: CanvasRenderingContext2D, grid: AnsiCellGrid, opts?: ViewOptions): void
 *   - AnsiView(props: { decoded: Decoded<AnsiCellGrid>; format: FormatInfo }): ReactElement
 * @invariants  painting is deterministic given the same grid and opts; no network, no file I/O.
 * @security    no user ids, no HTML; cells are rendered as glyphs, never injected as markup.
 * @tests       n/a (canvas needs a real 2D context; pure logic lives in decode/canon/exporters)
 * @spec        handler-ansi spec (REQ-AN-5), blueprint §8.4, §10.2
 */

import React, { useEffect, useRef } from 'react';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { AnsiCellGrid } from './decode.ts';

export interface ViewOptions {
  ice?: boolean;
  crt?: boolean;
}

const CELL_W = 8;
const CELL_H = 16;

const COLOR_MAP: Record<string, [number, number, number]> = {
  default: [0, 0, 0],
  black: [0, 0, 0],
  red: [255, 0, 0],
  green: [0, 255, 0],
  yellow: [255, 255, 0],
  blue: [0, 0, 255],
  magenta: [255, 0, 255],
  cyan: [0, 255, 255],
  white: [255, 255, 255],
  'bright black': [85, 85, 85],
  'bright red': [255, 55, 55],
  'bright green': [0, 255, 85],
  'bright yellow': [255, 255, 85],
  'bright blue': [55, 55, 255],
  'bright magenta': [255, 55, 255],
  'bright cyan': [85, 255, 255],
  'bright white': [255, 255, 255],
};

/** iCE palette: bright primaries are narrowed toward the classic iCE hues. */
const ICE_COLOR_MAP: Record<string, [number, number, number]> = {
  ...COLOR_MAP,
  'bright black': [33, 33, 33],
  'bright red': [168, 0, 0],
  'bright green': [0, 105, 21],
  'bright yellow': [168, 168, 0],
  'bright blue': [0, 0, 85],
  'bright magenta': [105, 0, 105],
  'bright cyan': [0, 105, 105],
  'bright white': [105, 105, 105],
};

function colorOf(name: string, ice: boolean): [number, number, number] {
  return (ice ? ICE_COLOR_MAP : COLOR_MAP)[name] ?? COLOR_MAP.default;
}

/**
 * Paints the cell grid onto a 2D context at a fixed VGA cell resolution.
 * iCE toggle swaps the bright palette; CRT toggle overlays scanlines.
 */
export function paintGrid(ctx: CanvasRenderingContext2D, grid: AnsiCellGrid, opts: ViewOptions = {}): void {
  const ice = opts.ice ?? false;
  const crt = opts.crt ?? false;
  const w = grid.cols * CELL_W;
  const h = grid.rows * CELL_H;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);
  ctx.font = `${CELL_H}px monospace`;
  ctx.textBaseline = 'top';
  for (let r = 0; r < grid.rows; r += 1) {
    for (let c = 0; c < grid.cols; c += 1) {
      const cell = grid.cells[r]?.[c];
      const bg = colorOf(cell?.bg ?? 'default', ice);
      const fg = colorOf(cell?.fg ?? 'default', ice);
      ctx.fillStyle = `rgb(${bg[0]},${bg[1]},${bg[2]})`;
      ctx.fillRect(c * CELL_W, r * CELL_H, CELL_W, CELL_H);
      if (cell && cell.char !== ' ') {
        ctx.fillStyle = `rgb(${fg[0]},${fg[1]},${fg[2]})`;
        ctx.fillText(cell.char, c * CELL_W, r * CELL_H);
      }
    }
  }
  if (crt) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
    for (let y = 0; y < h; y += 3) {
      ctx.fillRect(0, y, w, 1);
    }
  }
  ctx.restore();
}

interface AnsiViewProps {
  decoded: Decoded<AnsiCellGrid>;
  format: FormatInfo;
}

/** React view: paints the decoded cell grid onto a canvas sized to the grid. */
export function AnsiView({ decoded, format }: AnsiViewProps): React.ReactElement {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const { cols, rows } = decoded.payload;
  const width = cols * CELL_W;
  const height = rows * CELL_H;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    paintGrid(ctx, decoded.payload, { ice: false, crt: false });
  }, [decoded]);

  return (
    <canvas
      ref={ref}
      data-format={format.id}
      width={width}
      height={height}
      style={{ width: '100%', height: 'auto', imageRendering: 'pixelated' }}
      aria-label={`Decoded ANSI art grid ${cols} by ${rows}`}
    />
  );
}

export default AnsiView;
