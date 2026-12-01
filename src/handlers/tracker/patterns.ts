/**
 * @file        src/handlers/tracker/patterns.ts
 * @purpose     Formats MOD pattern cells for the static pattern view, in classic tracker notation:
 *              note + octave, sample number in hex, effect + parameter in hex ("C-2 01 C40").
 * @layer       handlers/tracker (pure: no I/O)
 * @keyFunctions
 *   - patternRows(mod, patternIndex): string[][]
 *   - noteName(period): string
 * @invariants  Out-of-range pattern indexes return []; every cell is exactly 10 characters.
 * @security    Output is fixed-alphabet text built from numbers (no file strings).
 * @tests       src/handlers/tracker/patterns.test.ts
 */

import type { TrackerModule } from './decode.ts';

export const ROWS_PER_PATTERN = 64;
const NOTES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];

/** ProTracker periods at finetune 0, octaves 1 to 3 (C-1 = 856 ... B-3 = 113). */
const PERIODS = [
  856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453,
  428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226,
  214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113,
];

/** "C-2" for a period in the table, "???" for an off-table period, "---" for no note. */
export function noteName(period: number): string {
  if (period === 0) return '---';
  let best = -1;
  let bestDiff = Infinity;
  PERIODS.forEach((p, i) => {
    const d = Math.abs(p - period);
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  });
  // Finetune moves a period by a few percent; further away it is not a ProTracker note.
  if (best < 0 || bestDiff > PERIODS[best]! * 0.03) return '???';
  return `${NOTES[best % 12]}${Math.floor(best / 12) + 1}`;
}

const hex = (value: number, width: number): string => value.toString(16).toUpperCase().padStart(width, '0');

/** Rows of formatted cells for one pattern; [] when the pattern does not exist. */
export function patternRows(mod: Pick<TrackerModule, 'channels' | 'patternData'>, patternIndex: number): string[][] {
  const cellsPerPattern = ROWS_PER_PATTERN * mod.channels;
  const start = patternIndex * cellsPerPattern * 4;
  if (!Number.isInteger(patternIndex) || patternIndex < 0 || mod.channels < 1 || start + cellsPerPattern * 4 > mod.patternData.length) {
    return [];
  }
  const d = mod.patternData;
  const rows: string[][] = [];
  for (let row = 0; row < ROWS_PER_PATTERN; row += 1) {
    const cells: string[] = [];
    for (let ch = 0; ch < mod.channels; ch += 1) {
      const o = start + (row * mod.channels + ch) * 4;
      const b0 = d[o] ?? 0;
      const b1 = d[o + 1] ?? 0;
      const b2 = d[o + 2] ?? 0;
      const b3 = d[o + 3] ?? 0;
      const period = ((b0 & 0x0f) << 8) | b1;
      const sample = (b0 & 0xf0) | (b2 >> 4);
      const effect = b2 & 0x0f;
      cells.push(`${noteName(period)} ${sample === 0 ? '..' : hex(sample, 2)} ${effect === 0 && b3 === 0 ? '...' : hex(effect, 1) + hex(b3, 2)}`);
    }
    rows.push(cells);
  }
  return rows;
}
