/**
 * @file        src/handlers/ansi/canon.ts
 * @purpose     Canonical JSON serialisation of an ANSI cell grid and its SHA-256 content digest.
 * @layer       handler (pure: no I/O, no clock, no randomness)
 * @keyFunctions
 *   - canonicalGridJson(grid: AnsiCellGrid): string
 *   - gridSha256Hex(grid: AnsiCellGrid): Promise<string>
 * @invariants  canonical JSON is deterministic (fixed key order, compact, rows-major); the digest
 *              changes iff the canonical JSON changes.
 * @security    none (pure serialization; file bytes are already validated by sniff/decode)
 * @tests       src/handlers/ansi/golden.test.ts
 * @spec        handler-ansi spec (REQ-AN-5), blueprint §8.4, §10.2
 */

import { sha256Hex } from '../../core/hash.ts';
import type { AnsiCellGrid } from './decode.ts';

/**
 * Serialises a cell grid to a deterministic JSON string: fixed key order
 * (cols, rows, cells; cells -> rows -> {char, fg, bg, bold, blink}), compact.
 */
export function canonicalGridJson(grid: AnsiCellGrid): string {
  return JSON.stringify({
    cols: grid.cols,
    rows: grid.rows,
    cells: grid.cells.map((row) =>
      row.map((c) => ({ char: c.char, fg: c.fg, bg: c.bg, bold: c.bold, blink: c.blink })),
    ),
  });
}

/** SHA-256 (lowercase hex) of the canonical JSON encoding of the grid. */
export async function gridSha256Hex(grid: AnsiCellGrid): Promise<string> {
  return sha256Hex(new TextEncoder().encode(canonicalGridJson(grid)));
}
