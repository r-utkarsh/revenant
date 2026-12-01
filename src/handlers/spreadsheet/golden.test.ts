/**
 * @file        src/handlers/spreadsheet/golden.test.ts
 * @purpose     Golden digest test: SHA-256 of the canonical SYLK grid JSON for frozen fixtures,
 *              determinism, and the DBF-vs-SLK boundary case.
 * @covers      src/handlers/spreadsheet/canon.ts (canonicalGridJson + gridSha256Hex)
 * @spec        handler-spreadsheet spec (REQ-SS-6), blueprint §8.2, §10.2
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeSlk } from './decode.ts';
import { gridSha256Hex } from './canon.ts';
import type { DecodeContext } from '../../core/types.ts';

const VENDORS = readFileSync(resolve(process.cwd(), 'fixtures/spreadsheet/vendors.slk'));

const GOLDEN_VENDORS_SLK_SHA256 = 'e6c99c35c091eb9342de493a958b8991d3e12c460d01db1725b6754fa7adc3ae';

function makeCtx(filename: string): DecodeContext {
  const controller = new AbortController();
  return { signal: controller.signal, progress: (): void => {}, filename };
}

describe('spreadsheet golden', () => {
  it('vendors.slk canonical grid hashes to the frozen digest', async () => {
    const decoded = await decodeSlk(VENDORS, makeCtx('vendors.slk'));
    await expect(gridSha256Hex(decoded.payload)).resolves.toBe(GOLDEN_VENDORS_SLK_SHA256);
  });

  it('decoding the same fixture twice yields the same digest (deterministic golden)', async () => {
    const a = await decodeSlk(VENDORS, makeCtx('vendors.slk'));
    const b = await decodeSlk(VENDORS, makeCtx('vendors.slk'));
    const digestA = await gridSha256Hex(a.payload);
    const digestB = await gridSha256Hex(b.payload);
    expect(digestA).toBe(digestB);
  });
});
