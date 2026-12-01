/**
 * @file        src/handlers/flash/sniff.test.ts
 * @purpose     Tests for SWF sniff: FWS/CWS signatures, extension-only fallback and negatives.
 * @covers      src/handlers/flash/sniff.ts
 * @spec        handler-flash spec (REQ-FL-1..REQ-FL-3), blueprint §7, §8.1
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sniff } from './sniff.ts';
import type { FileProbe } from '../../core/types.ts';

function probeFromFile(relativePath: string): FileProbe {
  const bytes = readFileSync(resolve(process.cwd(), relativePath));
  const size = bytes.length;
  return { name: relativePath.split('/').pop() ?? 'file', size, head: bytes.subarray(0, Math.min(4096, size)), tail: bytes.subarray(Math.max(0, size - 4096), size) };
}

function probeFromBytes(bytes: Uint8Array, name: string): FileProbe {
  const size = bytes.length;
  return { name, size, head: bytes.subarray(0, Math.min(4096, size)), tail: bytes.subarray(Math.max(0, size - 4096), size) };
}

function makeSwf(sig: 'FWS' | 'CWS' | 'ZWS', version = 6, len = 100): Uint8Array {
  const b = new Uint8Array(16).fill(0);
  b[0] = sig.charCodeAt(0); b[1] = sig.charCodeAt(1); b[2] = sig.charCodeAt(2);
  b[3] = version;
  b[4] = len & 0xff; b[5] = (len >> 8) & 0xff; b[6] = (len >> 16) & 0xff; b[7] = (len >> 24) & 0xff;
  return b;
}

describe('flash sniff', () => {
  it('identifies FWS and CWS fixtures at confidence 0.9 (a corrupt body still has a valid header)', () => {
    for (const path of [
      'fixtures/flash/hello-fws.swf',
      'fixtures/flash/hello-cws.swf',
      'fixtures/flash/corrupt-cws.swf',
      'fixtures/flash/purple-stage.swf',
    ]) {
      const results = sniff(probeFromFile(path));
      expect(results).toHaveLength(1);
      expect(results[0].formatId).toBe('swf');
      expect(results[0].confidence).toBe(0.9);
      expect(results[0].evidence.join(' ')).toMatch(/FWS|CWS/);
    }
  });

  it('identifies ZWS signature at 0.9 when header is plausible', () => {
    const results = sniff(probeFromBytes(makeSwf('ZWS', 13, 200), 'movie.swf'));
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ formatId: 'swf', confidence: 0.9 });
  });

  it('returns extension-only swf at 0.6 without a valid signature', () => {
    const results = sniff(probeFromBytes(new TextEncoder().encode('not swf'), 'movie.swf'));
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ formatId: 'swf', confidence: 0.6 });
  });

  it('returns no candidate for empty, random, or plain text without swf extension', () => {
    expect(sniff(probeFromBytes(new Uint8Array(0), 'empty.swf'))).toEqual([]);
    expect(sniff(probeFromBytes(new Uint8Array(64).fill(0x41), 'mystery.bin'))).toEqual([]);
    expect(sniff(probeFromBytes(new TextEncoder().encode('hello'), 'readme.txt'))).toEqual([]);
  });
});
