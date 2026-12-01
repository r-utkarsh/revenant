/**
 * @file        src/handlers/ansi/sniff.test.ts
 * @purpose     Tests for the ANSI/BBS art sniff: SAUCE00 positive, ESC-density positive, negatives.
 * @covers      src/handlers/ansi/sniff.ts
 * @spec        handler-ansi spec (REQ-AN-1..REQ-AN-3), blueprint §7, §8.4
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

describe('ansi sniff', () => {
  it('identifies bbs-art.ans via SAUCE00 + sane structure at confidence 0.9', () => {
    const results = sniff(probeFromFile('fixtures/ansi/bbs-art.ans'));
    expect(results).toHaveLength(1);
    expect(results[0].formatId).toBe('ansi');
    expect(results[0].confidence).toBe(0.9);
    expect(results[0].evidence.join(' ')).toContain('SAUCE');
  });

  it('identifies dialup-menu.ans via ESC density at confidence 0.6', () => {
    const results = sniff(probeFromFile('fixtures/ansi/dialup-menu.ans'));
    expect(results).toHaveLength(1);
    expect(results[0].formatId).toBe('ansi');
    expect(results[0].confidence).toBe(0.6);
    expect(results[0].evidence.join(' ')).toContain('ECMA-48');
  });

  it('returns no candidate for an empty file', () => {
    expect(sniff(probeFromBytes(new Uint8Array(0), 'empty.ans'))).toEqual([]);
  });

  it('returns no candidate for a 1-byte file', () => {
    expect(sniff(probeFromBytes(new Uint8Array([0x1b]), 'one.ans'))).toEqual([]);
  });

  it('returns no candidate for non-ANSI bytes with an ANSI extension', () => {
    const bytes = new Uint8Array(64).fill(0xab); // deterministic non-escape byte pattern
    expect(sniff(probeFromBytes(bytes, 'mystery.ans'))).toEqual([]);
  });

  it('returns no candidate for plain text without escape sequences', () => {
    expect(sniff(probeFromBytes(new TextEncoder().encode('hello world'), 'readme.txt'))).toEqual([]);
  });
});
