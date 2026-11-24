/**
 * @file        src/handlers/images/conformance.test.ts
 * @purpose     Handler conformance tests for the assembled images handler: registry wiring, declared
 *              formats, the REQ-3 sniff rules (extension-only cap, signature beats extension) and
 *              decode dispatch through the real handler object.
 * @covers      src/handlers/images/index.ts, src/handlers/images/sniff.ts, src/handlers/images/decode.ts
 * @spec        handler-images spec (REQ-IM-1..REQ-IM-6), core-identify REQ-3, blueprint §7, §8.5
 */

import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FileProbe, DecodeContext } from '../../core/types.ts';
import { getHandler, reset } from '../../core/registry.ts';
import { imagesHandler } from './index.ts';
import type { ImageRgba } from './decode.ts';

function probeFromBytes(bytes: Uint8Array, name: string): FileProbe {
  const size = bytes.length;
  const head = bytes.subarray(0, Math.min(4096, size));
  const tail = bytes.subarray(Math.max(0, size - 4096), size);
  return { name, size, head, tail };
}

function makeCtx(filename: string): DecodeContext {
  const controller = new AbortController();
  return { signal: controller.signal, progress: (): void => {}, filename };
}

describe('images handler conformance', () => {
  afterAll(() => {
    reset();
  });

  it('registers the assembled images handler in the core registry', () => {
    expect(getHandler('images')).toBe(imagesHandler);
  });

  it('declares both PCX and TGA formats', () => {
    const formatIds = imagesHandler.formats.map((format) => format.id).sort();
    expect(formatIds).toEqual(['pcx', 'tga']);
  });

  it('never returns confidence above 0.6 from the extension alone (REQ-3 rule 1)', () => {
    for (const name of ['note.pcx', 'note.tga']) {
      const probe = probeFromBytes(new TextEncoder().encode('plain text'), name);
      const results = imagesHandler.sniff(probe);
      expect(results).toHaveLength(1);
      expect(results.every((r) => r.confidence <= 0.6)).toBe(true);
    }
  });

  it('recognises the PCX signature even with a mismatched extension (REQ-3 rule 2)', () => {
    const pcx = readFileSync(resolve(process.cwd(), 'fixtures/images/bones-8bit.pcx'));
    const results = imagesHandler.sniff(probeFromBytes(pcx, 'bones.unknown'));
    expect(results).toHaveLength(1);
    expect(results[0].formatId).toBe('pcx');
    expect(results[0].confidence).toBe(0.9);
  });

  it('decodes PCX and TGA fixtures through the assembled handler', async () => {
    for (const name of ['bones-4bit.pcx', 'bones-paletted.tga']) {
      const bytes = readFileSync(resolve(process.cwd(), 'fixtures/images', name));
      const decoded = await imagesHandler.decode(bytes, makeCtx(name));
      const payload = decoded.payload as ImageRgba;
      expect(payload.data.length).toBe(payload.width * payload.height * 4);
      expect(decoded.fidelity).toBe('full');
    }
  });

  it('exposes a View and the PNG exporter', () => {
    expect(imagesHandler.View).toBeDefined();
    expect(imagesHandler.exporters.map((e) => e.id)).toEqual(['png']);
  });
});
