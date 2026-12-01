/**
 * @file        src/handlers/spreadsheet/View.tsx
 * @purpose     Table renderer for the decoded spreadsheet grid (sheet 1) with the format label.
 * @layer       handler (React for the DOM view only; decode stays pure)
 * @keyFunctions
 *   - toMatrix(grid: Grid): (string | number)[][]
 *   - SpreadsheetView(props): ReactElement
 * @invariants  Deterministic row/column order; missing cells render empty; no network, no file I/O.
 * @security    Values render as text nodes only (no innerHTML); no user ids.
 * @tests       src/handlers/spreadsheet/View.test.tsx
 * @spec        handler-spreadsheet spec (REQ-SS-5), blueprint §8.2
 */

import React from 'react';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { Grid } from './decode.ts';

/** Rendering more DOM cells than this freezes the tab; the full grid stays available as CSV. */
export const VIEW_MAX_ROWS = 500;
export const VIEW_MAX_COLS = 64;

export function toMatrix(grid: Grid, maxRows = Infinity, maxCols = Infinity): (string | number)[][] {
  const { cells } = grid;
  if (cells.length === 0) {
    return [];
  }

  const map = new Map<string, string | number>();
  let maxRow = 0;
  let maxCol = 0;
  for (const cell of cells) {
    if (cell.row > maxRows || cell.col > maxCols) continue;
    map.set(`${cell.row}:${cell.col}`, cell.value);
    maxRow = Math.max(maxRow, cell.row);
    maxCol = Math.max(maxCol, cell.col);
  }

  const matrix: (string | number)[][] = [];
  for (let row = 1; row <= maxRow; row += 1) {
    const values: (string | number)[] = [];
    for (let col = 1; col <= maxCol; col += 1) {
      values.push(map.get(`${row}:${col}`) ?? '');
    }
    matrix.push(values);
  }
  return matrix;
}

export interface SpreadsheetViewProps {
  decoded: Decoded<Grid>;
  format: FormatInfo;
}

export function SpreadsheetView({ decoded, format }: SpreadsheetViewProps): React.ReactElement {
  const matrix = toMatrix(decoded.payload, VIEW_MAX_ROWS, VIEW_MAX_COLS);
  const clipped = decoded.payload.rows > VIEW_MAX_ROWS || decoded.payload.cols > VIEW_MAX_COLS;

  return (
    <section
      aria-label="Spreadsheet viewer"
      className="flex w-full max-w-3xl flex-col gap-4 rounded-none border border-grave bg-surface p-6"
    >
      <header className="flex items-baseline justify-between gap-4">
        <h2 className="font-display text-2xl text-bone">{format.name}</h2>
        <p className="font-mono text-sm text-grave">{format.software}</p>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-mono text-sm">
          <tbody>
            {matrix.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((value, colIndex) => {
                  const isHeader = rowIndex === 0;
                  return (
                    <td
                      key={colIndex}
                      className={
                        isHeader
                          ? 'border border-grave px-2 py-1 text-bone'
                          : 'border border-grave px-2 py-1 text-grave'
                      }
                    >
                      {String(value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {clipped ? (
        <p className="font-mono text-xs text-ember">
          Showing the first {Math.min(decoded.payload.rows, VIEW_MAX_ROWS)} rows and{' '}
          {Math.min(decoded.payload.cols, VIEW_MAX_COLS)} columns of {decoded.payload.rows} x {decoded.payload.cols}.
          The CSV export contains every cell.
        </p>
      ) : null}

      {decoded.losses.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {decoded.losses.map((loss) => (
            <li key={loss} className="font-mono text-xs text-grave">
              {loss}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
