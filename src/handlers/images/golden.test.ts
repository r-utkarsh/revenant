/**
 * @file        src/handlers/images/golden.test.ts
 * @purpose     Golden digest test: SHA-256 of each fixture's decoded RGBA buffer, plus determinism.
 * @covers      src/handlers/images/decode.ts (RGBA output), src/handlers/images/png.ts
 * @spec        handler-images spec (REQ-IM-5, REQ-IM-6), blueprint §8.5, §10.2
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeImage } from './decode.ts';
import { encodeRgbaPng } from './png.ts';
import { sha256Hex } from '../../core/hash.ts';
import type { DecodeContext } from '../../core/types.ts';

const FIXTURES = {
  'bones-8bit.pcx': 'f82622e544d7b3f33cbedb69f7ac61a7ec36c150779b90ebbfc274d3117cb7f5',
  'bones-4bit.pcx': '3f1dbe7a961dfc3dcfab00755688f994393cde0771505af4dd360526bf12a30b',
  'bones-raw.tga': 'f82622e544d7b3f33cbedb69f7ac61a7ec36c150779b90ebbfc274d3117cb7f5',
  'bones-rle.tga': '800a839aa6f68b095b5e5a300637c6b0a83ccca56dab8344a3ff0e6c857731b7',
  'bones-paletted.tga': '82aaa42612974263b41cf7ad6d87d9b3cdd7fbe3a1d2139feba4b741051a22f4',
} as const;

function makeCtx(filename: string): DecodeContext {
  const controller = new AbortController();
  return { signal: controller.signal, progress: (): void => {}, filename };
}

describe('images golden', () => {
  for (const [filename, golden] of Object.entries(FIXTURES)) {
    it(`${filename} RGBA buffer hashes to the frozen digest`, async () => {
      const bytes = readFileSync(resolve(process.cwd(), 'fixtures/images', filename));
      const decoded = await decodeImage(bytes, makeCtx(filename));
      const digest = await sha256Hex(decoded.payload.data);
      expect(digest).toBe(golden);
    });
  }

  it('decoding the same fixture twice yields identical RGBA and PNG bytes', async () => {
    const bytes = readFileSync(resolve(process.cwd(), 'fixtures/images/bones-rle.tga'));
    const a = await decodeImage(bytes, makeCtx('bones-rle.tga'));
    const b = await decodeImage(bytes, makeCtx('bones-rle.tga'));
    expect(await sha256Hex(a.payload.data)).toBe(await sha256Hex(b.payload.data));
    expect(Array.from(encodeRgbaPng(a.payload))).toEqual(Array.from(encodeRgbaPng(b.payload)));
  });
});
