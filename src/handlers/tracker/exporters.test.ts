/**
 * @file        src/handlers/tracker/exporters.test.ts
 * @purpose     Tests for tracker exports: WAV RIFF header, metadata JSON shape, and exporter metadata.
 * @covers      src/handlers/tracker/exporters.ts, src/handlers/tracker/wav.ts
 * @spec        handler-tracker spec (REQ-TR-5), blueprint §8.3
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMod } from './decode.ts';
import { toMetadataJson, wavExporter, metadataExporter } from './exporters.ts';

function makeCtx(filename: string) {
  return { signal: new AbortController().signal, progress: (): void => {}, filename };
}

function readBlob(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe('tracker exporters', () => {
  it('exports a WAV with RIFF/WAVE header', async () => {
    const bytes = readFileSync(resolve(process.cwd(), 'fixtures/tracker/jingle.mod'));
    const decoded = await decodeMod(bytes, makeCtx('jingle.mod'));
    const blob = await wavExporter.run(decoded);
    const out = await readBlob(blob);
    expect(String.fromCharCode(...out.subarray(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...out.subarray(8, 12))).toBe('WAVE');
    expect(wavExporter).toMatchObject({ id: 'wav', mime: 'audio/wav', extension: 'wav' });
  });

  it('exports deterministic metadata JSON containing sample names', async () => {
    const bytes = readFileSync(resolve(process.cwd(), 'fixtures/tracker/greetings.mod'));
    const decoded = await decodeMod(bytes, makeCtx('greetings.mod'));
    const a = toMetadataJson(decoded);
    const b = toMetadataJson(decoded);
    expect(a).toBe(b);
    expect(a).toContain('HI THERE BBS WORLD');
    expect(a).toContain('Greetings From 1994');
    const blob = await metadataExporter.run(decoded);
    expect(blob.type).toContain('application/json');
  });
});
