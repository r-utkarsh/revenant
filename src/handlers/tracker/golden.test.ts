/**
 * @file        src/handlers/tracker/golden.test.ts
 * @purpose     Golden digest test: SHA-256 of each fixture's metadata JSON (blueprint §11 tracker golden).
 * @covers      src/handlers/tracker/decode.ts, src/handlers/tracker/exporters.ts
 * @spec        handler-tracker spec (REQ-TR-4, REQ-TR-5), blueprint §8.3, §11
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMod } from './decode.ts';
import { toMetadataJson } from './exporters.ts';
import { sha256Hex } from '../../core/hash.ts';
import type { DecodeContext } from '../../core/types.ts';

const FIXTURES = {
  'jingle.mod': 'ac23221253b9f6c2f3d503a99081c90e06f8e23f951663947fdf69853f5a6f2d',
  'greetings.mod': '50af9d2ae4458ab48c9e7b9cc5006f41e7965191f8ee72932f60ae7d49f16493',
} as const;

function makeCtx(filename: string): DecodeContext {
  return { signal: new AbortController().signal, progress: (): void => {}, filename };
}

describe('tracker golden', () => {
  for (const [filename, golden] of Object.entries(FIXTURES)) {
    it(`${filename} metadata JSON hashes to the frozen digest`, async () => {
      const bytes = readFileSync(resolve(process.cwd(), 'fixtures/tracker', filename));
      const decoded = await decodeMod(bytes, makeCtx(filename));
      const digest = await sha256Hex(new TextEncoder().encode(toMetadataJson(decoded)));
      expect(digest).toBe(golden);
    });
  }

  it('decoding the same fixture twice yields identical metadata and WAV bytes', async () => {
    const bytes = readFileSync(resolve(process.cwd(), 'fixtures/tracker/jingle.mod'));
    const a = await decodeMod(bytes, makeCtx('jingle.mod'));
    const b = await decodeMod(bytes, makeCtx('jingle.mod'));
    expect(toMetadataJson(a)).toBe(toMetadataJson(b));
    expect(Array.from(a.payload.wav)).toEqual(Array.from(b.payload.wav));
  });
});
