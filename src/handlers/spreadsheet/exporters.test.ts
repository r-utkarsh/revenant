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
import { toCsv, csvExporter, toJson, jsonExporter, spreadsheetExporters } from './exporters.ts';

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
    expect(csvExporter.label).toBe('CSV · sheet 1');
    expect(csvExporter.mime).toBe('text/csv');
    expect(csvExporter.extension).toBe('csv');

    const decoded = await decodeSlk(VENDORS, makeCtx('vendors.slk'));
    const blob = await csvExporter.run(decoded);
    expect(blob.type).toContain('text/csv');
    const text = await readBlob(blob);
    expect(text).toContain('Ada Lovelace');
  });
});

describe('csv export injection (security contract rule 8)', () => {
  it('prefixes text cells starting with = + - @ tab or CR with a single quote', async () => {
    const slk = new TextEncoder().encode(
      'ID;P\n' +
        'C;Y1;X1;K"=HYPERLINK(x)"\n' +
        'C;Y1;X2;K"+1"\n' +
        'C;Y1;X3;K"-2"\n' +
        'C;Y1;X4;K"@SUM(A1)"\n' +
        'C;Y1;X5;K-42\n' +
        'C;Y1;X6;K"plain"\n' +
        'E\n',
    );
    const decoded = await decodeSlk(slk, makeCtx('inject.slk'));
    const [line] = toCsv(decoded).split('\n');
    expect(line).toBe(`'=HYPERLINK(x),'+1,'-2,'@SUM(A1),-42,plain`);
  });
});

describe('json export', () => {
  it('writes typed cells in row-major order, keeps DBF display text, and carries fidelity and losses', async () => {
    const decoded = {
      payload: {
        rows: 2,
        cols: 2,
        cells: [
          { row: 2, col: 1, value: 0.5, type: 'n' as const, text: '0.50' },
          { row: 1, col: 1, value: '=HYPERLINK("x")', type: 's' as const },
        ],
      },
      facts: {},
      fidelity: 'partial' as const,
      losses: ['formatting dropped'],
    };
    const json = JSON.parse(toJson(decoded));
    expect(json).toEqual({
      sheet: 1,
      rows: 2,
      cols: 2,
      fidelity: 'partial',
      losses: ['formatting dropped'],
      cells: [
        { row: 1, col: 1, type: 's', value: '=HYPERLINK("x")' },
        { row: 2, col: 1, type: 'n', value: 0.5, text: '0.50' },
      ],
    });
    const blob = await jsonExporter.run(decoded);
    expect(blob.type).toBe('application/json');
    expect(jsonExporter.extension).toBe('json');
    expect(spreadsheetExporters.map((e) => e.id)).toEqual(['csv', 'json']);
  });
});