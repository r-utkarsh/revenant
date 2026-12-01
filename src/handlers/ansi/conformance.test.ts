/**
 * @file        src/handlers/ansi/conformance.test.ts
 * @purpose     Handler conformance tests for the assembled ANSI handler: registry wiring and
 *              the REQ-3 sniff rules (extension-only cap, signature beats extension) expressed
 *              against the real handler object. The shared core helper is FWS-shaped (magic at
 *              offset 0), which cannot express the SAUCE-at-size-128 anchored magic, so the
 *              handler-level rules are asserted here against the real sniff.
 * @covers      src/handlers/ansi/index.ts, src/handlers/ansi/sniff.ts
 * @spec        handler-ansi spec (REQ-AN-1..REQ-AN-5), core-identify REQ-3, blueprint §7, §8.4
 */

import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FileProbe } from '../../core/types.ts';
import { getHandler, reset } from '../../core/registry.ts';
import { ansiHandler } from './index.ts';
import type { Handler } from '../../core/types.ts';

function probeFromBytes(bytes: Uint8Array, name: string): FileProbe {
  const size = bytes.length;
  const head = bytes.subarray(0, Math.min(4096, size));
  const tail = bytes.subarray(Math.max(0, size - 4096), size);
  return { name, size, head, tail };
}

describe('ansi handler conformance', () => {
  afterAll(() => {
    reset();
  });

  it('registers the assembled ansi handler in the core registry', () => {
    expect(getHandler('ansi')).toBe(ansiHandler);
  });

  it('never returns confidence above 0.6 from the extension alone (REQ-3 rule 1)', () => {
    const handler: Handler = getHandler('ansi') as Handler;
    const zeroProbe = probeFromBytes(new Uint8Array(16), 'dummy.ans');
    const results = handler.sniff(zeroProbe).filter((r) => r.formatId === 'ansi');
    expect(results).toHaveLength(0);
    expect(results.every((r) => r.confidence <= 0.6)).toBe(true);
  });

  it('recognises the SAUCE signature even with a mismatched extension (REQ-3 rule 2)', () => {
    const handler: Handler = getHandler('ansi') as Handler;
    const art = readFileSync(resolve(process.cwd(), 'fixtures/ansi/bbs-art.ans'));
    const probe = probeFromBytes(art, 'art.unknown');
    const results = handler.sniff(probe).filter((r) => r.formatId === 'ansi');
    expect(results).toHaveLength(1);
    expect(results[0].confidence).toBe(0.9);
  });
});
