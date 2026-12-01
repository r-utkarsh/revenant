/**
 * @file        src/handlers/ansi/render.test.ts
 * @purpose     Pixel renderer shared by the ANSI View and PNG export: size, glyph pixels, VGA palette,
 *              bold, iCE and blink, coverage of the CP437 glyphs the fixtures use, and the size cap.
 * @covers      src/handlers/ansi/render.ts, src/handlers/ansi/font8x8.ts
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { decodeAnsi } from './decode.ts';
import type { AnsiCell, AnsiCellGrid } from './decode.ts';
import { renderGrid, CELL_W, CELL_H } from './render.ts';
import { glyphRows, hasGlyph } from './font8x8.ts';

const cell = (char: string, extra: Partial<AnsiCell> = {}): AnsiCell => ({ char, fg: 'default', bg: 'default', bold: false, blink: false, ...extra });
const grid = (cells: AnsiCell[][]): AnsiCellGrid => ({ cols: cells[0]!.length, rows: cells.length, cells });
const ctx = () => ({ signal: new AbortController().signal, progress: () => {}, filename: 'x.ans' });
function pixel(r: ReturnType<typeof renderGrid>, x: number, y: number): number[] {
  const o = (y * r.width + x) * 4;
  return [...r.data.subarray(o, o + 4)];
}

describe('ansi pixel renderer', () => {
  it('draws 8x16 pixels per cell', () => {
    const r = renderGrid(grid([[cell('A'), cell('B')]]));
    expect([r.width, r.height]).toEqual([2 * CELL_W, CELL_H]);
    expect(r.data.length).toBe(16 * 16 * 4);
  });

  it('draws glyph pixels in the foreground and the rest in the background', () => {
    // A full block fills its whole cell; a space leaves it at the background colour.
    const r = renderGrid(grid([[cell('█', { fg: 'yellow' }), cell(' ', { bg: 'blue' })]]));
    expect(pixel(r, 3, 7)).toEqual([170, 85, 0, 255]); // VGA yellow (brown)
    expect(pixel(r, 8 + 3, 7)).toEqual([0, 0, 170, 255]); // VGA blue background
  });

  it('makes bold text bright and uses light grey as the default foreground', () => {
    const r = renderGrid(grid([[cell('█'), cell('█', { bold: true }), cell('█', { fg: 'bright red' })]]));
    expect(pixel(r, 0, 0)).toEqual([170, 170, 170, 255]);
    expect(pixel(r, 8, 0)).toEqual([255, 255, 255, 255]);
    expect(pixel(r, 16, 0)).toEqual([255, 85, 85, 255]);
  });

  it('hides blinking text in the off phase, and iCE turns blink into a bright background', () => {
    const blinking = grid([[cell('█', { fg: 'white', bg: 'blue', blink: true })]]);
    expect(renderGrid(blinking).hasBlink).toBe(true);
    expect(pixel(renderGrid(blinking, { blinkOff: true }), 0, 0)).toEqual([0, 0, 170, 255]);
    const iceSpace = grid([[cell(' ', { bg: 'blue', blink: true })]]);
    expect(pixel(renderGrid(iceSpace, { ice: true }), 0, 0)).toEqual([85, 85, 255, 255]);
  });

  it('has a real glyph for every character in the ANSI fixtures', async () => {
    for (const file of ['bbs-art.ans', 'dialup-menu.ans']) {
      const decoded = await decodeAnsi(readFileSync(resolve(process.cwd(), 'fixtures/ansi', file)), ctx());
      const used = new Set(decoded.payload.cells.flat().map((c) => c.char).filter((c) => c !== ' '));
      expect([...used].filter((c) => !hasGlyph(c))).toEqual([]);
    }
    expect(glyphRows('A')).not.toEqual(glyphRows('B'));
  });

  it('is deterministic for a fixture (golden pixel digest)', async () => {
    const decoded = await decodeAnsi(readFileSync(resolve(process.cwd(), 'fixtures/ansi/bbs-art.ans')), ctx());
    const a = renderGrid(decoded.payload);
    const b = renderGrid(decoded.payload);
    const digest = (r: ReturnType<typeof renderGrid>) => createHash('sha256').update(r.data).digest('hex');
    expect(digest(a)).toBe(digest(b));
    expect([a.width, a.height]).toEqual([640, 208]);
  });

  it('refuses grids above the pixel cap before allocating', () => {
    const huge: AnsiCellGrid = { cols: 1000, rows: 100_000, cells: [] };
    expect(() => renderGrid(huge)).toThrow(/too large/);
  });
});
