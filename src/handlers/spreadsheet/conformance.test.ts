/**
 * @file        src/handlers/spreadsheet/conformance.test.ts
 * @purpose     Handler conformance tests for the assembled spreadsheet handler: registry wiring,
 *              declared formats, the REQ-3 sniff rules (extension-only cap, signature beats
 *              extension) and decode dispatch through the real handler object.
 * @covers      src/handlers/spreadsheet/index.ts, src/handlers/spreadsheet/sniff.ts,
 *              src/handlers/spreadsheet/decode.ts
 * @spec        handler-spreadsheet spec (REQ-SS-1..REQ-SS-6), core-identify REQ-3, blueprint §7, §8.2
 */

import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FileProbe } from '../../core/types.ts';
import type { DecodeContext } from '../../core/types.ts';
import { getHandler, reset } from '../../core/registry.ts';
import { spreadsheetHandler } from './index.ts';
import type { Grid } from './decode.ts';

function probeFromBytes(bytes: Uint8Array, name: string): FileProbe {
  const size = bytes.length;
  const head = bytes.subarray(0, Math.min(4096, size));
  const tail = bytes.subarray(Math.max(0, size - 4096), size);
  return { name, size, head, tail };
}

function makeCtx(filename: string): DecodeContext {
  const controller = new AbortController();
  return { signal: controller.signal, progress: (): void => {}, filename };
}

describe('spreadsheet handler conformance', () => {
  afterAll(() => {
    reset();
  });

  it('registers the assembled spreadsheet handler in the core registry', () => {
    expect(getHandler('spreadsheet')).toBe(spreadsheetHandler);
  });

  it('declares both SLK and DBF formats', () => {
    const formatIds = spreadsheetHandler.formats.map((format) => format.id).sort();
    expect(formatIds).toEqual(['dbf', 'slk']);
  });

  it('never returns confidence above 0.6 from the extension alone (REQ-3 rule 1)', () => {
    const probe = probeFromBytes(new TextEncoder().encode('plain text'), 'note.slk');
    const results = spreadsheetHandler.sniff(probe).filter((r) => r.formatId === 'slk');
    expect(results).toHaveLength(1);
    expect(results.every((r) => r.confidence <= 0.6)).toBe(true);
  });

  it('recognises the SLK signature even with a mismatched extension (REQ-3 rule 2)', () => {
    const slk = readFileSync(resolve(process.cwd(), 'fixtures/spreadsheet/vendors.slk'));
    const probe = probeFromBytes(slk, 'vendors.unknown');
    const results = spreadsheetHandler.sniff(probe).filter((r) => r.formatId === 'slk');
    expect(results).toHaveLength(1);
    expect(results[0].confidence).toBe(0.8);
  });

  it('decodes an SLK fixture through the assembled handler', async () => {
    const slk = readFileSync(resolve(process.cwd(), 'fixtures/spreadsheet/vendors.slk'));
    const decoded = await spreadsheetHandler.decode(slk, makeCtx('vendors.slk'));
    const payload = decoded.payload as Grid;
    expect(payload.rows).toBeGreaterThanOrEqual(2);
    expect(payload.cols).toBeGreaterThanOrEqual(2);
    expect(payload.cells.length).toBeGreaterThan(0);
  });

  it('decodes a DBF fixture through the assembled handler', async () => {
    const dbf = readFileSync(resolve(process.cwd(), 'fixtures/spreadsheet/vendors.dbf'));
    const decoded = await spreadsheetHandler.decode(dbf, makeCtx('vendors.dbf'));
    const payload = decoded.payload as Grid;
    expect(payload.cells.some((cell) => cell.value === 'NAME')).toBe(true);
  });
});
