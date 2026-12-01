/**
 * @file        src/handlers/images/decode.test.ts
 * @purpose     Tests for PCX and TGA decode: exact RGBA pixels, RLE, palettes, TGA origin flip,
 *              truncation, corrupt headers, dispatch and abort.
 * @covers      src/handlers/images/decode.ts
 * @spec        handler-images spec (REQ-IM-5), blueprint §8.5, §19
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeImage, decodePcx, decodeTga } from './decode.ts';
import type { ImageRgba } from './decode.ts';
import { RevenantError } from '../../core/types.ts';
import type { DecodeContext } from '../../core/types.ts';

const PCX_8 = readFileSync(resolve(process.cwd(), 'fixtures/images/bones-8bit.pcx'));
const PCX_4 = readFileSync(resolve(process.cwd(), 'fixtures/images/bones-4bit.pcx'));
const TGA_RAW = readFileSync(resolve(process.cwd(), 'fixtures/images/bones-raw.tga'));
const TGA_RLE = readFileSync(resolve(process.cwd(), 'fixtures/images/bones-rle.tga'));
const TGA_PAL = readFileSync(resolve(process.cwd(), 'fixtures/images/bones-paletted.tga'));

function makeCtx(filename: string, signal?: AbortSignal): DecodeContext {
  return {
    signal: signal ?? new AbortController().signal,
    progress: (): void => {},
    filename,
  };
}

function rgbaAt(image: ImageRgba, x: number, y: number): [number, number, number, number] {
  const offset = (y * image.width + x) * 4;
  return [
    image.data[offset] ?? 0,
    image.data[offset + 1] ?? 0,
    image.data[offset + 2] ?? 0,
    image.data[offset + 3] ?? 0,
  ];
}

const PHOSPHOR: [number, number, number, number] = [0x7c, 0xff, 0xb2, 0xff];
const EMBER: [number, number, number, number] = [0xff, 0x6a, 0x3d, 0xff];
const BG: [number, number, number, number] = [0x07, 0x08, 0x0a, 0xff];

describe('images decode (PCX)', () => {
  it('decodes the 8bpp RLE fixture with the trailer palette', async () => {
    const decoded = await decodePcx(PCX_8, makeCtx('bones-8bit.pcx'));
    const image = decoded.payload;

    expect(image.width).toBe(64);
    expect(image.height).toBe(48);
    expect(image.data.length).toBe(64 * 48 * 4);
    expect(rgbaAt(image, 0, 0)).toEqual(PHOSPHOR);
    expect(rgbaAt(image, 10, 10)).toEqual(BG);
    expect(decoded.fidelity).toBe('full');
    expect(decoded.facts).toMatchObject({ width: 64, height: 48, bitsPerPixel: 8 });
  });

  it('decodes the 4bpp fixture with the header palette', async () => {
    const decoded = await decodePcx(PCX_4, makeCtx('bones-4bit.pcx'));
    const image = decoded.payload;

    expect(image.width).toBe(48);
    expect(image.height).toBe(32);
    // Role 1 maps to EGA index 10 (85, 255, 85).
    expect(rgbaAt(image, 0, 0)).toEqual([85, 255, 85, 255]);
    expect(rgbaAt(image, 10, 10)).toEqual([0, 0, 0, 255]);
  });

  it('throws CORRUPT for a truncated PCX header', async () => {
    const promise = decodePcx(PCX_8.subarray(0, 64), makeCtx('bad.pcx'));
    await expect(promise).rejects.toMatchObject({ code: 'CORRUPT' });
  });

  it('throws CORRUPT when the 8bpp trailer palette is missing', async () => {
    const promise = decodePcx(PCX_8.subarray(0, PCX_8.length - 769), makeCtx('bad.pcx'));
    await expect(promise).rejects.toMatchObject({ code: 'CORRUPT' });
  });

  it('throws ABORTED when the caller aborts', async () => {
    const controller = new AbortController();
    controller.abort();
    const promise = decodePcx(PCX_8, makeCtx('bones-8bit.pcx', controller.signal));
    await expect(promise).rejects.toMatchObject({ code: 'ABORTED' });
  });
});

describe('images decode (TGA)', () => {
  it('decodes the raw 24bpp top-left fixture', async () => {
    const decoded = await decodeTga(TGA_RAW, makeCtx('bones-raw.tga'));
    const image = decoded.payload;

    expect(image.width).toBe(64);
    expect(image.height).toBe(48);
    expect(rgbaAt(image, 0, 0)).toEqual(PHOSPHOR);
    expect(rgbaAt(image, 10, 10)).toEqual(BG);
    expect(decoded.fidelity).toBe('full');
  });

  it('decodes the RLE fixture and honours the bottom-left origin', async () => {
    const decoded = await decodeTga(TGA_RLE, makeCtx('bones-rle.tga'));
    const image = decoded.payload;

    expect(image.width).toBe(48);
    expect(image.height).toBe(48);
    // Motif moon at (34, 14) must be on the ember circle, and (34, 33) plain background.
    expect(rgbaAt(image, 34, 14)).toEqual(EMBER);
    expect(rgbaAt(image, 34, 33)).toEqual(BG);
  });

  it('decodes the colour-mapped fixture through the embedded map', async () => {
    const decoded = await decodeTga(TGA_PAL, makeCtx('bones-paletted.tga'));
    const image = decoded.payload;

    expect(image.width).toBe(48);
    expect(image.height).toBe(32);
    expect(rgbaAt(image, 0, 0)).toEqual(PHOSPHOR);
    expect(rgbaAt(image, 10, 10)).toEqual(BG);
  });

  it('throws CORRUPT for truncated pixel data', async () => {
    const promise = decodeTga(TGA_RAW.subarray(0, 18 + 10), makeCtx('bad.tga'));
    await expect(promise).rejects.toMatchObject({ code: 'CORRUPT' });
  });

  it('throws CORRUPT when a colour-mapped image loses its map', async () => {
    const corrupt = new Uint8Array(TGA_PAL);
    corrupt[5] = 0;
    corrupt[6] = 0; // colour map length = 0
    const promise = decodeTga(corrupt, makeCtx('bad.tga'));
    await expect(promise).rejects.toMatchObject({ code: 'CORRUPT' });
  });

  it('throws ABORTED when the caller aborts', async () => {
    const controller = new AbortController();
    controller.abort();
    const promise = decodeTga(TGA_RAW, makeCtx('bones-raw.tga', controller.signal));
    await expect(promise).rejects.toMatchObject({ code: 'ABORTED' });
  });
});

describe('images decode dispatch', () => {
  it('dispatches PCX and TGA bytes to the right decoder', async () => {
    const pcx = await decodeImage(PCX_4, makeCtx('bones-4bit.pcx'));
    expect(pcx.payload.width).toBe(48);
    const tga = await decodeImage(TGA_RAW, makeCtx('bones-raw.tga'));
    expect(tga.payload.height).toBe(48);
  });

  it('throws CORRUPT for unrecognised bytes', async () => {
    const promise = decodeImage(new Uint8Array([1, 2, 3, 4]), makeCtx('mystery.bin'));
    await expect(promise).rejects.toBeInstanceOf(RevenantError);
    await expect(promise).rejects.toMatchObject({ code: 'CORRUPT' });
  });

  it('reports progress ending at 1', async () => {
    const fractions: number[] = [];
    const controller = new AbortController();
    await decodePcx(PCX_8, {
      signal: controller.signal,
      progress: (fraction) => fractions.push(fraction),
      filename: 'bones-8bit.pcx',
    });
    expect(fractions.length).toBeGreaterThan(0);
    expect(fractions[fractions.length - 1]).toBe(1);
  });
});

describe('image size caps (security contract rule 1)', () => {
  function pcxHeader(width: number, height: number, bpp: number, planes: number, bytesPerLine: number): Uint8Array {
    const h = new Uint8Array(128 + 2);
    h[0] = 0x0a;
    h[1] = 5;
    h[2] = 1;
    h[3] = bpp;
    h[8] = (width - 1) & 0xff;
    h[9] = (width - 1) >> 8;
    h[10] = (height - 1) & 0xff;
    h[11] = (height - 1) >> 8;
    h[65] = planes;
    h[66] = bytesPerLine & 0xff;
    h[67] = bytesPerLine >> 8;
    return h;
  }

  it('rejects a 16384x16384 PCX with a tiny body before allocating its scan buffer', async () => {
    const bomb = pcxHeader(16384, 16384, 8, 1, 16384);
    const started = Date.now();
    await expect(decodePcx(bomb, makeCtx('bomb.pcx'))).rejects.toMatchObject({ code: 'CORRUPT' });
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('rejects a PCX whose bytes-per-line is far larger than the width needs', async () => {
    const bad = pcxHeader(8, 8, 8, 1, 65535);
    await expect(decodePcx(bad, makeCtx('wide.pcx'))).rejects.toMatchObject({ code: 'CORRUPT' });
  });

  it('decodes a 1 bpp x 4 plane EGA PCX using all 16 palette entries', async () => {
    const width = 8;
    const header = pcxHeader(width, 1, 1, 4, 1);
    for (let i = 0; i < 16; i += 1) header[16 + i * 3] = i * 16; // red ramp
    // Four planes of one byte each: pixel 0 has every plane bit set -> index 15.
    const body = new Uint8Array([0x80, 0x80, 0x80, 0x80]);
    const file = new Uint8Array(128 + body.length);
    file.set(header.subarray(0, 128));
    file.set(body, 128);
    const decoded = await decodePcx(file, makeCtx('ega.pcx'));
    expect(decoded.payload.data[0]).toBe(15 * 16);
  });

  it('rejects a raw TGA with a truncated body before allocating', async () => {
    const tga = new Uint8Array(18 + 4);
    tga[2] = 2;
    tga[12] = 0x00;
    tga[13] = 0x40; // width 16384
    tga[14] = 0x00;
    tga[15] = 0x10; // height 4096
    tga[16] = 24;
    await expect(decodeTga(tga, makeCtx('bomb.tga'))).rejects.toBeInstanceOf(RevenantError);
  });
});
