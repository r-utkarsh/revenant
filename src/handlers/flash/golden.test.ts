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
  // Digests changed on 2026-11-30 when stageWidth/stageHeight (px) joined the facts; payload unchanged.
  'hello-fws.swf': '2cc6e29e240bc4e5b6c911e8a315d7dc3df7ecc69a4c893eaa192d3348dea7c8',
  'hello-cws.swf': 'cb945636de2d1a28e7db9af205d5cb4f74dbacbfe7e4500460fbc9733649e059',
  // Stage RECT survives the 12 zlib bytes; frame rate and count do not.
  'corrupt-cws.swf': '4e9d4dc15881d129eb0c5f3df4211f01ab7335f7b3acae8172cf6e718bdd8b4f',
  // 320x240 px (6400x4800 twips), 12 fps, 1 frame, 29 bytes.
  'purple-stage.swf': '9244c7e510012fc000ef1d7212dc05a65bca7612c2045b26b06d1bcefc9f2d69',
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
