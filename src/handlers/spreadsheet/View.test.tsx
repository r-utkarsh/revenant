/**
 * @file        src/handlers/spreadsheet/View.test.tsx
 * @purpose     Tests for the spreadsheet View: table rows, header cells, format label.
 * @covers      src/handlers/spreadsheet/View.tsx
 * @spec        handler-spreadsheet spec (REQ-SS-5), blueprint §8.2
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { SpreadsheetView } from './View.tsx';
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
    expect(container.textContent).toContain('SYLK spreadsheet');
  });
});
