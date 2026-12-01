/**
 * @file        src/handlers/spreadsheet/canon.ts
 * @purpose     Canonical JSON serialisation of a decoded spreadsheet grid and its SHA-256 content digest.
 * @layer       handler (pure: no I/O, no clock, no randomness)
 * @keyFunctions
 *   - canonicalGridJson(grid: Grid): string
 *   - gridSha256Hex(grid: Grid): Promise<string>
 * @invariants  canonical JSON is deterministic (fixed key order, compact, sorted row-major cells);
 *              the digest changes iff the canonical JSON changes.
 * @security    none (pure serialization; input bytes are validated by sniff/decode)
 * @tests       src/handlers/spreadsheet/golden.test.ts
 * @spec        handler-spreadsheet spec (REQ-SS-6), blueprint §8.2, §10.2
 */

import { sha256Hex } from '../../core/hash.ts';
import type { Grid } from './decode.ts';

/** Serialises a grid to deterministic JSON: fixed key order, cells sorted row-major. */
export function canonicalGridJson(grid: Grid): string {
  const cells = grid.cells
    .slice()
    .sort((a, b) => a.row - b.row || a.col - b.col)
    // text is only present for formatted DBF numbers, so grids without it (SLK golden) hash as before.
    .map((c) => (c.text === undefined ? { row: c.row, col: c.col, value: c.value, type: c.type } : { row: c.row, col: c.col, value: c.value, type: c.type, text: c.text }));

  return JSON.stringify({ rows: grid.rows, cols: grid.cols, cells });
}

/** SHA-256 (lowercase hex) of the canonical JSON encoding of the grid. */
export async function gridSha256Hex(grid: Grid): Promise<string> {
  return sha256Hex(new TextEncoder().encode(canonicalGridJson(grid)));
}
