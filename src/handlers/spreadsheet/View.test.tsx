/**
 * @file        src/handlers/spreadsheet/View.test.tsx
 * @purpose     Tests for the spreadsheet View: table rows, header cells, format label.
 * @covers      src/handlers/spreadsheet/View.tsx
 * @spec        handler-spreadsheet spec (REQ-SS-5), blueprint §8.2
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { SpreadsheetView, columnName } from './View.tsx';
import type { Decoded } from '../../core/types.ts';
import type { FormatInfo } from '../../core/types.ts';
import type { Grid } from './decode.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FORMAT: FormatInfo = {
  id: 'slk',
  name: 'SYLK spreadsheet',
  software: 'Multiplan / Excel 1.x',
  extensions: ['slk'],
};

const DECODED: Decoded<Grid> = {
  payload: {
    rows: 2,
    cols: 2,
    cells: [
      { row: 1, col: 1, value: 'NAME', type: 's' },
      { row: 1, col: 2, value: 'YEAR', type: 's' },
      { row: 2, col: 1, value: 'Ada Lovelace', type: 's' },
      { row: 2, col: 2, value: 1843, type: 'n' },
    ],
  },
  facts: {},
  fidelity: 'full',
  losses: [],
};

describe('SpreadsheetView', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
    }
    container?.remove();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = null;
  });

  it('renders the grid as a table with the cell values', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<SpreadsheetView decoded={DECODED} format={FORMAT} />);
    });

    const table = container.querySelector('table');
    expect(table).not.toBeNull();
    expect(container.textContent).toContain('NAME');
    expect(container.textContent).toContain('Ada Lovelace');
    expect(container.textContent).toContain('1843');
    const headers = Array.from(container.querySelectorAll('thead th')).map((th) => th.textContent);
    expect(headers).toEqual(['', 'A', 'B']);
    expect(container.textContent).toContain('A1: "NAME"');
    const grid = container.querySelector('[tabindex="0"]') as HTMLElement;
    await act(async () => {
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(container.textContent).toContain('B2: 1843');
    expect(columnName(0)).toBe('A');
    expect(columnName(25)).toBe('Z');
    expect(columnName(26)).toBe('AA');
    expect(columnName(701)).toBe('ZZ');
  });

  it('shows a DBF number with its stored decimals in the cell and the status line', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    const decoded: Decoded<Grid> = {
      ...DECODED,
      payload: { rows: 1, cols: 1, cells: [{ row: 1, col: 1, value: 1234.5, type: 'n', text: '1234.50' }] },
    };
    await act(async () => {
      root = createRoot(container);
      root.render(<SpreadsheetView decoded={decoded} format={FORMAT} />);
    });
    expect(container.querySelector('td')?.textContent).toBe('1234.50');
    expect(container.textContent).toContain('A1: 1234.50');
  });
});
