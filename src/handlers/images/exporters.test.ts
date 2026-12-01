/**
 * @file        src/handlers/images/exporters.test.ts
 * @purpose     Tests for the image PNG export: PNG structure (signature, IHDR RGBA, IEND),
 *              determinism, exporter metadata and Blob contents.
 * @covers      src/handlers/images/png.ts, src/handlers/images/exporters.ts
 * @spec        handler-images spec (REQ-IM-6), blueprint §8.5, §10.2
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodePcx } from './decode.ts';
import { encodeRgbaPng } from './png.ts';
import { pngExporter } from './exporters.ts';
import type { ImageRgba } from './decode.ts';

const PCX_8 = readFileSync(resolve(process.cwd(), 'fixtures/images/bones-8bit.pcx'));

function makeCtx(filename: string): Parameters<typeof decodePcx>[1] {
  const controller = new AbortController();
  return { signal: controller.signal, progress: (): void => {}, filename };
}

function u32be(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) |
      ((bytes[offset + 1] ?? 0) << 16) |
      ((bytes[offset + 2] ?? 0) << 8) |
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function readBlob(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('images PNG export', () => {
  it('writes a well-formed 8-bit RGBA PNG', () => {
    const image: ImageRgba = {
      width: 2,
      height: 1,
      data: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]),
    };
    const png = encodeRgbaPng(image);

    expect(Array.from(png.subarray(0, 8))).toEqual(PNG_SIGNATURE);
    expect(String.fromCharCode(...png.subarray(12, 16))).toBe('IHDR');
    expect(u32be(png, 16)).toBe(2);
    expect(u32be(png, 20)).toBe(1);
    expect(png[24]).toBe(8); // bit depth
    expect(png[25]).toBe(6); // colour type RGBA
    expect(String.fromCharCode(...png.subarray(png.length - 8, png.length - 4))).toBe('IEND');
  });

  it('is deterministic for the same image', async () => {
    const decoded = await decodePcx(PCX_8, makeCtx('bones-8bit.pcx'));
    const a = encodeRgbaPng(decoded.payload);
    const b = encodeRgbaPng(decoded.payload);
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it('spans multiple stored zlib blocks for large images', () => {
    const image: ImageRgba = {
      width: 200,
      height: 100,
      data: new Uint8Array(200 * 100 * 4),
    };
    const png = encodeRgbaPng(image);
    expect(png.length).toBeGreaterThan(200 * 100 * 4);
    expect(Array.from(png.subarray(0, 8))).toEqual(PNG_SIGNATURE);
  });

  it('exposes a PNG exporter with the expected metadata and blob', async () => {
    expect(pngExporter.id).toBe('png');
    expect(pngExporter.label).toBe('PNG image');
    expect(pngExporter.mime).toBe('image/png');
    expect(pngExporter.extension).toBe('png');

    const decoded = await decodePcx(PCX_8, makeCtx('bones-8bit.pcx'));
    const blob = await pngExporter.run(decoded);
    expect(blob.type).toContain('image/png');
    const bytes = await readBlob(blob);
    expect(Array.from(bytes.subarray(0, 8))).toEqual(PNG_SIGNATURE);
  });
});
