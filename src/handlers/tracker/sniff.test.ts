/**
 * @file        src/handlers/tracker/sniff.test.ts
 * @purpose     Tests for tracker sniff: M.K. tag at offset 1080, extension-only fallback and negatives.
 * @covers      src/handlers/tracker/sniff.ts
 * @spec        handler-tracker spec (REQ-TR-1..REQ-TR-3), blueprint §7, §8.3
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

function makeMod(tag: string): Uint8Array {
  const bytes = new Uint8Array(1084);
  bytes.set(new TextEncoder().encode('TEST'), 0);
  bytes.set(new TextEncoder().encode(tag), 1080);
  return bytes;
}

describe('tracker sniff', () => {
  it('identifies M.K. fixtures at confidence 0.9 with evidence', () => {
    for (const [path, title] of [
      ['fixtures/tracker/jingle.mod', 'Revenant Demo Jingle'],
      ['fixtures/tracker/greetings.mod', 'Greetings From 1994'],
    ] as const) {
      const results = sniff(probeFromFile(path));
      expect(results).toHaveLength(1);
      expect(results[0].formatId).toBe('mod');
      expect(results[0].confidence).toBe(0.9);
      expect(results[0].evidence.join(' ')).toContain('M.K.');
      expect(results[0].evidence.join(' ')).toContain(title);
    }
  });

  it('identifies known tagged variants at 0.9', () => {
    for (const tag of ['M!K!', '4CHN', '6CHN', '8CHN', 'FLT4', 'FLT8']) {
      const results = sniff(probeFromBytes(makeMod(tag), 'song.mod'));
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({ formatId: 'mod', confidence: 0.9 });
    }
  });

  it('returns extension-only mod at confidence 0.6 without a known tag', () => {
    const results = sniff(probeFromBytes(new TextEncoder().encode('not a mod'), 'song.mod'));
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ formatId: 'mod', confidence: 0.6 });
  });

  it('returns no candidate for empty, random, or plain text without mod extension', () => {
    expect(sniff(probeFromBytes(new Uint8Array(0), 'empty.mod'))).toEqual([]);
    expect(sniff(probeFromBytes(new Uint8Array(2048).fill(0xab), 'mystery.bin'))).toEqual([]);
    expect(sniff(probeFromBytes(new TextEncoder().encode('hello world'), 'readme.txt'))).toEqual([]);
  });
});
