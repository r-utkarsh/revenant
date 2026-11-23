/**
 * @file        scripts/fixtures/writers/sylk.ts
 * @purpose     SYLK (.slk) fixture: `ID;P` header, cell records, `E` terminator,
 *              CRLF line endings.
 * @layer       dev tooling
 * @reference   SYLK is a semicolon-separated text format. `C;Y<row>;X<col>;K<value>`
 *              sets a cell; strings are quoted, numbers are bare. `E` ends the file.
 */

import { assert } from '../lib.ts';
import type { GeneratedFixture } from '../lib.ts';

interface SylkCell {
  row: number; // 1-based
  col: number; // 1-based
  value: string | number;
}

function cellRecord(cell: SylkCell): string {
  assert(cell.row >= 1 && cell.col >= 1, 'SYLK rows and columns are 1-based');
  const value =
    typeof cell.value === 'string'
      ? // SYLK doubles an embedded quote and forbids raw CR/LF.
        `"${cell.value.replace(/"/g, '""').replace(/[\r\n]/g, ' ')}"`
      : String(cell.value);
  return `C;Y${cell.row};X${cell.col};K${value}`;
}

export function buildSylk(cells: SylkCell[]): Uint8Array {
  const rows = Math.max(1, ...cells.map((cell) => cell.row));
  const cols = Math.max(1, ...cells.map((cell) => cell.col));
  const lines: string[] = [
    'ID;P',
    'P;PGeneral',
    'P;P0',
    'P;P0.00',
    'F;P0;DG0G8;M255',
    `B;Y${rows};X${cols};D0 0 ${Math.min(700, cols * 180)} 180 ${Math.min(700, cols * 180)}`,
    ...cells.map(cellRecord),
    'E',
  ];
  return new TextEncoder().encode(lines.join('\r\n') + '\r\n');
}

export function buildSylkFixtures(): GeneratedFixture[] {
  const headers = ['NAME', 'TITLE', 'YEAR', 'SCORE'];
  const rows: Array<[string, string, number, number]> = [
    ['Ada Lovelace', 'First Programmer', 1843, 99.5],
    ['Grace Hopper', 'Compiler Midwife', 1952, 98.0],
    ['Alan Turing', 'Machine Dreamer', 1936, 97.5],
  ];

  const cells: SylkCell[] = headers.map((value, index) => ({
    row: 1,
    col: index + 1,
    value,
  }));
  rows.forEach((row, rowIndex) => {
    cells.push(
      { row: rowIndex + 2, col: 1, value: row[0] },
      { row: rowIndex + 2, col: 2, value: row[1] },
      { row: rowIndex + 2, col: 3, value: row[2] },
      { row: rowIndex + 2, col: 4, value: row[3] },
    );
  });

  return [
    {
      path: 'fixtures/spreadsheet/vendors.slk',
      formatId: 'slk',
      bytes: buildSylk(cells),
      notes:
        'SYLK text: ID;P header, 4x4 grid (NAME/TITLE/YEAR/SCORE plus three rows), ' +
        'CRLF line endings, E terminator.',
    },
  ];
}
