/**
 * @file        src/handlers/flash/golden.test.ts
 * @purpose     Golden digest test for Flash: hashes header facts JSON (blueprint §11: "sniff plus
 *              header facts; playback checked in smoke test").
 * @covers      src/handlers/flash/decode.ts
 * @spec        handler-flash spec (REQ-FL-4), blueprint §11
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeSwf } from './decode.ts';
import { sha256Hex } from '../../core/hash.ts';

const FIXTURES = {
  'hello-fws.swf': '3d81b02c202b50e16ea50796fe0f2637e6f7f1b53ed0ceabb0ef342b3029daa4',
  'hello-cws.swf': 'cffb519143e4ee6c6da59c9860019ecddc53ab8bdcc3df73a3092e3732659fbc',
  // Stage RECT survives the 12 zlib bytes; frame rate and count do not.
  'corrupt-cws.swf': 'ecca8784397e7d800a640e973fd3711371d15ea0befb49f1858b0169e7b7ba53',
  // 320x240 px (6400x4800 twips), 12 fps, 1 frame, 29 bytes.
  'purple-stage.swf': 'a2b24cd3006597124d3d4445837298d36fa2b2c295f801be71a121cfcafb7359',
} as const;

function factsJson(decoded: Awaited<ReturnType<typeof decodeSwf>>): string {
  const p = decoded.payload;
  return JSON.stringify({
    signature: p.signature,
    version: p.version,
    uncompressedLength: p.uncompressedLength,
    frameSize: p.frameSize ?? null,
    frameRate: p.frameRate ?? null,
    frameCount: p.frameCount ?? null,
    facts: decoded.facts,
  });
}

describe('flash golden', () => {
  for (const [filename, golden] of Object.entries(FIXTURES)) {
    it(`${filename} header facts hash to the frozen digest`, async () => {
      const bytes = readFileSync(resolve(process.cwd(), 'fixtures/flash', filename));
      const decoded = await decodeSwf(bytes, { signal: new AbortController().signal, progress: () => {}, filename });
      const digest = await sha256Hex(new TextEncoder().encode(factsJson(decoded)));
      expect(digest).toBe(golden);
    });
  }
});
