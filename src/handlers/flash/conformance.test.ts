/**
 * @file        src/handlers/flash/conformance.test.ts
 * @purpose     Conformance tests for the assembled Flash handler: registry, formats, REQ-3 sniff rules,
 *              decode dispatch, exporters and needsMainThread.
 * @covers      src/handlers/flash/index.ts
 * @spec        handler-flash spec (REQ-FL-1..REQ-FL-5), core-identify REQ-3, blueprint §8.1
 */

import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DecodeContext, FileProbe } from '../../core/types.ts';
import { getHandler, reset } from '../../core/registry.ts';
import { flashHandler } from './index.ts';
import type { SwfPayload } from './decode.ts';

function probeFromBytes(bytes: Uint8Array, name: string): FileProbe {
  return { name, size: bytes.length, head: bytes.subarray(0, Math.min(4096, bytes.length)), tail: bytes.subarray(Math.max(0, bytes.length - 4096), bytes.length) };
}
function makeCtx(filename: string): DecodeContext {
  return { signal: new AbortController().signal, progress: () => {}, filename };
}

describe('flash handler conformance', () => {
  afterAll(() => { reset(); });

  it('registers the assembled flash handler', () => {
    expect(getHandler('flash')).toBe(flashHandler);
  });

  it('declares SWF format and decodes in the worker (playback lives in the sandboxed View)', () => {
    expect(flashHandler.formats.map((f) => f.id)).toEqual(['swf']);
    expect(flashHandler.needsMainThread).toBeUndefined();
  });

  it('never returns confidence above 0.6 from extension alone (REQ-3 rule 1)', () => {
    const results = flashHandler.sniff(probeFromBytes(new TextEncoder().encode('plain'), 'movie.swf'));
    expect(results).toHaveLength(1);
    expect(results[0].confidence).toBeLessThanOrEqual(0.6);
  });

  it('recognises SWF signature with mismatched extension (REQ-3 rule 2)', () => {
    const bytes = readFileSync(resolve(process.cwd(), 'fixtures/flash/hello-fws.swf'));
    const results = flashHandler.sniff(probeFromBytes(bytes, 'movie.bin'));
    expect(results[0]).toMatchObject({ formatId: 'swf', confidence: 0.9 });
  });

  it('decodes an SWF fixture through the handler', async () => {
    const bytes = readFileSync(resolve(process.cwd(), 'fixtures/flash/hello-cws.swf'));
    const decoded = await flashHandler.decode(bytes, makeCtx('hello-cws.swf'));
    expect((decoded.payload as SwfPayload).signature).toBe('CWS');
  });

  it('exposes View and swf+embed exporters', () => {
    expect(flashHandler.View).toBeDefined();
    expect(flashHandler.exporters.map((e) => e.id).sort()).toEqual(['swf', 'swf-embed']);
  });
});
