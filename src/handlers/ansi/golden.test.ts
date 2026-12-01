/**
 * @file        src/handlers/ansi/golden.test.ts
 * @purpose     Golden digest test: SHA-256 of the canonical cell-grid JSON for frozen fixtures.
 * @covers      src/handlers/ansi/canon.ts (canonicalGridJson + gridSha256Hex)
 * @spec        handler-ansi spec (REQ-AN-5), blueprint §8.4, §10.2
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeAnsi } from './decode.ts';
import { gridSha256Hex } from './canon.ts';
import type { DecodeContext } from '../../core/types.ts';

const BBS_ART = readFileSync(resolve(process.cwd(), 'fixtures/ansi/bbs-art.ans'));
const DIALUP = readFileSync(resolve(process.cwd(), 'fixtures/ansi/dialup-menu.ans'));

// Updated 2026-11-30: the previous digest froze a bug where the wrapped last line overwrote row 13
// ("standards." lost "ndards."). The grid now grows to 14 rows and keeps the text.
const GOLDEN_BBS_ART_SHA256 = '5760435885218cd97a7c21f8b8d5a3fab21278570a0ca79919cc58bb0386c849';
const GOLDEN_DIALUP_SHA256 = 'd58502fab607e103da43e34c460901ae3377d841762edc9f68af618d5b1dfa51';

function makeCtx(filename: string): DecodeContext {
  const controller = new AbortController();
  return { signal: controller.signal, progress: (): void => {}, filename };
}

describe('ansi golden', () => {
  it('bbs art cell grid hashes to the frozen canonical digest', async () => {
    const decoded = await decodeAnsi(BBS_ART, makeCtx('bbs-art.ans'));
    await expect(gridSha256Hex(decoded.payload)).resolves.toBe(GOLDEN_BBS_ART_SHA256);
  });

  it('dialup menu cell grid hashes to its own frozen canonical digest', async () => {
    const decoded = await decodeAnsi(DIALUP, makeCtx('dialup-menu.ans'));
    await expect(gridSha256Hex(decoded.payload)).resolves.toBe(GOLDEN_DIALUP_SHA256);
  });

  it('decoding the same fixture twice yields the same digest (deterministic golden)', async () => {
    const a = await decodeAnsi(BBS_ART, makeCtx('bbs-art.ans'));
    const b = await decodeAnsi(BBS_ART, makeCtx('bbs-art.ans'));
    const digestA = await gridSha256Hex(a.payload);
    const digestB = await gridSha256Hex(b.payload);
    expect(digestA).toBe(digestB);
    await expect(gridSha256Hex(a.payload)).resolves.toBe(GOLDEN_BBS_ART_SHA256);
  });
});
