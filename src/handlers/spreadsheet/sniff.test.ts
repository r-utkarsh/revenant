/**
 * @file        src/handlers/spreadsheet/sniff.test.ts
 * @purpose     Tests for the spreadsheet sniff: SLK and DBF positives, extension-only cap, negatives.
 * @covers      src/handlers/spreadsheet/sniff.ts
 * @spec        handler-spreadsheet spec (REQ-SS-1..REQ-SS-4), blueprint §7, §8.2
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sniff } from './sniff.ts';
import type { FileProbe } from '../../core/types.ts';

function probeFromFile(relativePath: string): FileProbe {
  const bytes = readFileSync(resolve(process.cwd(), relativePath));
  const size = bytes.length;
  const head = bytes.subarray(0, Math.min(4096, size));
  const tail = bytes.subarray(Math.max(0, size - 4096), size);
  const name = relativePath.split('/').pop() ?? 'file';
  return { name, size, head, tail };
}

function probeFromBytes(bytes: Uint8Array, name: string): FileProbe {
  const size = bytes.length;
  const head = bytes.subarray(0, Math.min(4096, size));
  const tail = bytes.subarray(Math.max(0, size - 4096), size);
  return { name, size, head, tail };
}

describe('spreadsheet sniff', () => {
  it('identifies vendors.slk via ID;P magic at confidence 0.8', () => {
    const results = sniff(probeFromFile('fixtures/spreadsheet/vendors.slk'));
    expect(results).toHaveLength(1);
    expect(results[0].formatId).toBe('slk');
    expect(results[0].confidence).toBe(0.8);
    expect(results[0].evidence.join(' ')).toContain('ID;P');
  });

  it('identifies vendors.dbf via 0x03 header at confidence 0.8', () => {
    const results = sniff(probeFromFile('fixtures/spreadsheet/vendors.dbf'));
    expect(results).toHaveLength(1);
    expect(results[0].formatId).toBe('dbf');
    expect(results[0].confidence).toBe(0.8);
  });

  it('returns extension-only slk at confidence 0.6 for .slk without signature', () => {
    const results = sniff(probeFromBytes(new TextEncoder().encode('plain text'), 'note.slk'));
    expect(results).toHaveLength(1);
    expect(results[0].formatId).toBe('slk');
    expect(results[0].confidence).toBe(0.6);
  });

  it('returns extension-only dbf at confidence 0.6 for .dbf without signature', () => {
    const results = sniff(probeFromBytes(new TextEncoder().encode('plain text'), 'note.dbf'));
    expect(results).toHaveLength(1);
    expect(results[0].formatId).toBe('dbf');
    expect(results[0].confidence).toBe(0.6);
  });

  it('returns no candidate for an empty file', () => {
    expect(sniff(probeFromBytes(new Uint8Array(0), 'empty.slk'))).toEqual([]);
  });

  it('returns no candidate for random bytes', () => {
    const bytes = new Uint8Array(64).fill(0xab);
    expect(sniff(probeFromBytes(bytes, 'mystery.bin'))).toEqual([]);
  });

  it('returns no candidate for plain text without signature', () => {
    expect(sniff(probeFromBytes(new TextEncoder().encode('hello world'), 'readme.txt'))).toEqual([]);
  });
});
