/**
 * @file        src/handlers/spreadsheet/exporters.test.ts
 * @purpose     Tests for the spreadsheet CSV exporter: header row, cell values, CSV quoting.
 * @covers      src/handlers/spreadsheet/exporters.ts
 * @spec        handler-spreadsheet spec (REQ-SS-6), blueprint §8.2, §10.2
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeSlk } from './decode.ts';
import { toCsv, csvExporter } from './exporters.ts';

const VENDORS = readFileSync(resolve(process.cwd(), 'fixtures/spreadsheet/vendors.slk'));

function makeCtx(filename: string): Parameters<typeof decodeSlk>[1] {
  const controller = new AbortController();
  return { signal: controller.signal, progress: (): void => {}, filename };
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe('spreadsheet exporters', () => {
  it('renders the decoded grid as CSV rows', async () => {
    const decoded = await decodeSlk(VENDORS, makeCtx('vendors.slk'));
    const text = toCsv(decoded);

    const lines = text.split('\n');
    expect(lines[0]).toBe('NAME,TITLE,YEAR,SCORE');
    expect(lines[1]).toBe('Ada Lovelace,First Programmer,1843,99.5');
    expect(lines[2]).toBe('Grace Hopper,Compiler Midwife,1952,98');
  });

  it('quotes values that contain commas, quotes or newlines', () => {
    const text = toCsv({
      payload: {
        rows: 2,
        cols: 2,
        cells: [
          { row: 1, col: 1, value: 'a,b', type: 's' },
          { row: 1, col: 2, value: 'say "hi"', type: 's' },
        ],
      },
      facts: {},
      fidelity: 'full',
      losses: [],
    });

    expect(text).toBe('"a,b","say ""hi"""');
  });

  it('exposes a CSV exporter with the expected metadata', async () => {
    expect(csvExporter.id).toBe('csv');
    expect(csvExporter.label).toBe('CSV (sheet 1)');
    expect(csvExporter.mime).toBe('text/csv');
    expect(csvExporter.extension).toBe('csv');

    const decoded = await decodeSlk(VENDORS, makeCtx('vendors.slk'));
    const blob = await csvExporter.run(decoded);
    expect(blob.type).toContain('text/csv');
    const text = await readBlob(blob);
    expect(text).toContain('Ada Lovelace');
  });
});
