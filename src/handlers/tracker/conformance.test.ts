/**
 * @file        src/handlers/tracker/conformance.test.ts
 * @purpose     Handler conformance tests for the assembled tracker handler: registry wiring, formats,
 *              REQ-3 sniff rules and decode dispatch through the real handler object.
 * @covers      src/handlers/tracker/index.ts, src/handlers/tracker/sniff.ts, src/handlers/tracker/decode.ts
 * @spec        handler-tracker spec (REQ-TR-1..REQ-TR-5), core-identify REQ-3, blueprint §7, §8.3
 */

import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DecodeContext, FileProbe } from '../../core/types.ts';
import { getHandler, reset } from '../../core/registry.ts';
import { trackerHandler } from './index.ts';
import type { TrackerModule } from './decode.ts';

function probeFromBytes(bytes: Uint8Array, name: string): FileProbe {
  const size = bytes.length;
  const head = bytes.subarray(0, Math.min(4096, size));
  const tail = bytes.subarray(Math.max(0, size - 4096), size);
  return { name, size, head, tail };
}

function makeCtx(filename: string): DecodeContext {
  return { signal: new AbortController().signal, progress: (): void => {}, filename };
}

describe('tracker handler conformance', () => {
  afterAll(() => {
    reset();
  });

  it('registers the assembled tracker handler in the core registry', () => {
    expect(getHandler('tracker')).toBe(trackerHandler);
  });

  it('declares the MOD format', () => {
    expect(trackerHandler.formats.map((f) => f.id)).toEqual(['mod']);
  });

  it('never returns confidence above 0.6 from the extension alone (REQ-3 rule 1)', () => {
    const probe = probeFromBytes(new TextEncoder().encode('plain text'), 'song.mod');
    const results = trackerHandler.sniff(probe);
    expect(results).toHaveLength(1);
    expect(results[0].confidence).toBeLessThanOrEqual(0.6);
  });

  it('recognises a MOD tag even with a mismatched extension (REQ-3 rule 2)', () => {
    const mod = readFileSync(resolve(process.cwd(), 'fixtures/tracker/jingle.mod'));
    const results = trackerHandler.sniff(probeFromBytes(mod, 'jingle.bin'));
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ formatId: 'mod', confidence: 0.9 });
  });

  it('decodes a MOD fixture through the assembled handler', async () => {
    const mod = readFileSync(resolve(process.cwd(), 'fixtures/tracker/greetings.mod'));
    const decoded = await trackerHandler.decode(mod, makeCtx('greetings.mod'));
    const payload = decoded.payload as TrackerModule;
    expect(payload.title).toBe('Greetings From 1994');
    expect(payload.wav.length).toBeGreaterThan(44);
  });

  it('exposes a View and WAV + metadata exporters', () => {
    expect(trackerHandler.View).toBeDefined();
    expect(trackerHandler.exporters.map((e) => e.id).sort()).toEqual(['metadata-json', 'wav']);
  });
});
