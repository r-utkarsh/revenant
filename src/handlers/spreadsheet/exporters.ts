/**
 * @file        src/handlers/spreadsheet/exporters.ts
 * @purpose     Spreadsheet embalm exports: CSV (sheet 1) and JSON (typed cells) over the decoded grid.
 * @layer       handlers/spreadsheet (pure: no I/O, deterministic output)
 * @keyFunctions
 *   - toCsv(decoded: Decoded<Grid>): string
 *   - csvExporter: Exporter<Grid>
 *   - toJson(decoded: Decoded<Grid>): string
 *   - jsonExporter: Exporter<Grid>
 * @invariants  RFC 4180 quoting for commas, quotes and newlines; deterministic row/column order.
 * @security    No network, no scripts; cell text is emitted as plain CSV text.
 * @tests       src/handlers/spreadsheet/exporters.test.ts
 * @spec        handler-spreadsheet spec (REQ-SS-6), blueprint §8.2, §10.2
 */

import type { Decoded, Exporter } from '../../core/types.ts';
import type { Cell, Grid } from './decode.ts';
import { cellText } from './decode.ts';

/** Cells that a spreadsheet would treat as a formula (contract rule 8). */
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

function csvCell(value: string | number, display: string): string {
  let text = display;
  // Neutralise formula injection in text cells; real numbers (including negatives) stay numeric.
  if (typeof value === 'string' && FORMULA_TRIGGER.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(decoded: Decoded<Grid>): string {
  const { cells } = decoded.payload;
  if (cells.length === 0) {
    return '';
  }

  const map = new Map<string, Cell>();
  let maxRow = 0;
  let maxCol = 0;
  for (const cell of cells) {
    map.set(`${cell.row}:${cell.col}`, cell);
    maxRow = Math.max(maxRow, cell.row);
    maxCol = Math.max(maxCol, cell.col);
  }

  const lines: string[] = [];
  for (let row = 1; row <= maxRow; row += 1) {
    const values: string[] = [];
    for (let col = 1; col <= maxCol; col += 1) {
      const cell = map.get(`${row}:${col}`);
      values.push(cell === undefined ? '' : csvCell(cell.value, cellText(cell)));
    }
    lines.push(values.join(','));
  }

  return lines.join('\n');
}

export const csvExporter: Exporter<Grid> = {
  id: 'csv',
  label: 'CSV · sheet 1',
  mime: 'text/csv',
  extension: 'csv',
  async run(decoded: Decoded<Grid>): Promise<Blob> {
    return new Blob([toCsv(decoded)], { type: 'text/csv;charset=utf-8' });
  },
};

/**
 * Decoded sheet as JSON: rows of display text (what the viewer and CSV show) plus typed cells.
 * No formula-prefixing here: JSON is data, not a spreadsheet, and every value is a JSON string or number.
 */
export function toJson(decoded: Decoded<Grid>): string {
  const { rows, cols, cells } = decoded.payload;
  const sorted = cells.slice().sort((a, b) => a.row - b.row || a.col - b.col);
  return JSON.stringify(
    {
      sheet: 1,
      rows,
      cols,
      fidelity: decoded.fidelity,
      losses: decoded.losses,
      cells: sorted.map((c) =>
        c.text === undefined
          ? { row: c.row, col: c.col, type: c.type, value: c.value }
          : { row: c.row, col: c.col, type: c.type, value: c.value, text: c.text },
      ),
    },
    null,
    2,
  );
}

export const jsonExporter: Exporter<Grid> = {
  id: 'json',
  label: 'JSON · cells',
  mime: 'application/json',
  extension: 'json',
  async run(decoded: Decoded<Grid>): Promise<Blob> {
    return new Blob([toJson(decoded)], { type: 'application/json' });
  },
};

export const spreadsheetExporters: Exporter<Grid>[] = [csvExporter, jsonExporter];
