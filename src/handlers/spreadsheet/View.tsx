/**
 * @file        src/handlers/spreadsheet/View.tsx
 * @purpose     Lotus-style grid for the decoded spreadsheet (sheet 1): column letters, row numbers, a
 *              cell cursor moved with the arrow keys, and the current cell shown in the status line.
 * @layer       handler (React for the DOM view only; decode stays pure)
 * @keyFunctions
 *   - toMatrix(grid: Grid): ViewCell[][]
 *   - columnName(index: number): string
 *   - SpreadsheetView(props): ReactElement
 * @invariants  Deterministic row/column order; missing cells render empty; no network, no file I/O.
 *              At most VIEW_MAX_ROWS x VIEW_MAX_COLS cells are drawn; the CSV export has every cell.
 * @security    Values render as text nodes only (no innerHTML); no user ids.
 * @tests       src/handlers/spreadsheet/View.test.tsx
 * @spec        handler-spreadsheet spec (REQ-SS-5), blueprint §8.2, DESIGN.md (09 Viewer Spreadsheet)
 */

import React, { useState } from 'react';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { Cell, Grid } from './decode.ts';
import { cellText } from './decode.ts';

/** Rendering more DOM cells than this freezes the tab; the full grid stays available as CSV. */
export const VIEW_MAX_ROWS = 500;
export const VIEW_MAX_COLS = 64;

/** Grid cell for display; null where the sheet has no cell. */
export type ViewCell = Pick<Cell, 'value' | 'text'> | null;

export function toMatrix(grid: Grid, maxRows = Infinity, maxCols = Infinity): ViewCell[][] {
  const { cells } = grid;
  if (cells.length === 0) {
    return [];
  }

  const map = new Map<string, Cell>();
  let maxRow = 0;
  let maxCol = 0;
  for (const cell of cells) {
    if (cell.row > maxRows || cell.col > maxCols) continue;
    map.set(`${cell.row}:${cell.col}`, cell);
    maxRow = Math.max(maxRow, cell.row);
    maxCol = Math.max(maxCol, cell.col);
  }

  const matrix: ViewCell[][] = [];
  for (let row = 1; row <= maxRow; row += 1) {
    const values: ViewCell[] = [];
    for (let col = 1; col <= maxCol; col += 1) {
      values.push(map.get(`${row}:${col}`) ?? null);
    }
    matrix.push(values);
  }
  return matrix;
}

/** 0 -> A, 25 -> Z, 26 -> AA, as spreadsheets name columns. */
export function columnName(index: number): string {
  let n = index + 1;
  let name = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

export interface SpreadsheetViewProps {
  decoded: Decoded<Grid>;
  format: FormatInfo;
}

export function SpreadsheetView({ decoded }: SpreadsheetViewProps): React.ReactElement {
  const matrix = toMatrix(decoded.payload, VIEW_MAX_ROWS, VIEW_MAX_COLS);
  const rows = matrix.length;
  const cols = matrix[0]?.length ?? 0;
  const clipped = decoded.payload.rows > VIEW_MAX_ROWS || decoded.payload.cols > VIEW_MAX_COLS;
  const [cursor, setCursor] = useState({ row: 0, col: 0 });

  const move = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const step: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const delta = step[event.key];
    if (!delta || rows === 0) return;
    event.preventDefault();
    setCursor((c) => ({
      row: Math.min(rows - 1, Math.max(0, c.row + delta[0])),
      col: Math.min(cols - 1, Math.max(0, c.col + delta[1])),
    }));
  };

  const current = matrix[cursor.row]?.[cursor.col] ?? null;
  const address = `${columnName(cursor.col)}${cursor.row + 1}`;
  const shown = current === null ? '' : typeof current.value === 'number' ? cellText(current) : `"${current.value}"`;

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="term border border-grave bg-black text-[22px] text-phosphor">
        <div className="flex justify-between gap-3 border-b border-lotus-rule px-3 py-1">
          <span aria-live="polite" className="truncate">
            {rows === 0 ? 'No cells' : `${address}: ${shown}`}
          </span>
          <span className="bg-phosphor px-2.5 text-bg">READY</span>
        </div>
        <div
          tabIndex={0}
          onKeyDown={move}
          aria-label="Spreadsheet grid. Arrow keys move the cell cursor."
          className="overflow-x-auto focus-visible:outline-offset-0"
        >
          {rows === 0 ? (
            <p className="px-3 py-2 text-lotus-soft">This sheet has no cells.</p>
          ) : (
            <table className="w-full min-w-[520px] border-collapse" aria-label="Sheet 1">
              <thead>
                <tr>
                  <th className="w-11 border border-bg bg-phosphor px-2.5 py-0.5 font-normal text-bg" />
                  {matrix[0]!.map((_, colIndex) => (
                    <th key={colIndex} scope="col" className="border border-bg bg-phosphor px-2.5 py-0.5 text-center font-normal text-bg">
                      {columnName(colIndex)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    <th scope="row" className="border border-bg bg-phosphor px-2.5 py-0.5 text-center font-normal text-bg">
                      {rowIndex + 1}
                    </th>
                    {row.map((value, colIndex) => {
                      const isCursor = rowIndex === cursor.row && colIndex === cursor.col;
                      return (
                        <td
                          key={colIndex}
                          onClick={() => setCursor({ row: rowIndex, col: colIndex })}
                          className={`whitespace-nowrap border border-lotus-rule px-3 py-0.5 ${typeof value?.value === 'number' ? 'text-right' : ''} ${
                            isCursor ? 'bg-phosphor text-bg' : ''
                          }`}
                        >
                          {value === null ? '' : cellText(value)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex justify-between gap-3 border-t border-lotus-rule px-3 py-1 text-lotus-soft">
          <span>Sheet 1 of 1</span>
          <span>
            {decoded.payload.rows} rows · {decoded.payload.cols} columns
          </span>
        </div>
      </div>
      {clipped ? (
        <p className="text-xs text-ember">
          Showing the first {Math.min(decoded.payload.rows, VIEW_MAX_ROWS)} rows and {Math.min(decoded.payload.cols, VIEW_MAX_COLS)}{' '}
          columns of {decoded.payload.rows} × {decoded.payload.cols}. The CSV export contains every cell.
        </p>
      ) : (
        <p className="text-xs text-muted">Arrow keys move the cell cursor once the grid has focus.</p>
      )}
    </div>
  );
}
