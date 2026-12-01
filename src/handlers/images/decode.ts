/**
 * @file        src/handlers/images/decode.ts
 * @purpose     Decodes PCX (RLE, paletted or planar) and TGA (raw/RLE, true-colour, grey,
 *              colour-mapped) into a plain RGBA payload for the viewer and PNG exporter.
 * @layer       handlers/images (pure: no I/O, honours ctx.signal, never swallows errors)
 * @keyFunctions
 *   - decodePcx(bytes, ctx): Promise<Decoded<ImageRgba>>
 *   - decodeTga(bytes, ctx): Promise<Decoded<ImageRgba>>
 *   - decodeImage(bytes, ctx): Promise<Decoded<ImageRgba>>
 * @invariants  data.length === width * height * 4; origin is always top-left; caps checked before
 *              allocation; RLE never writes past the declared pixel count; abort returns ABORTED.
 * @security    Caps: 16384 px per side, 64 Mpx total, PCX bytesPerLine within 64 bytes of raw;
 *              every read is bounds-checked; no network, no global state.
 * @tests       src/handlers/images/decode.test.ts
 * @spec        handler-images spec (REQ-IM-5), blueprint §8.5, §19
 */

import type { DecodeContext, Decoded } from '../../core/types.ts';
import { RevenantError } from '../../core/types.ts';
import { readPcxHeader, readTgaHeader } from './sniff.ts';

export interface ImageRgba {
  width: number;
  height: number;
  /** RGBA bytes, row-major, top-left origin. */
  data: Uint8Array;
}

const PCX_HEADER_SIZE = 128;
const TGA_HEADER_SIZE = 18;

function u16le(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function checkAbort(ctx: DecodeContext): void {
  if (ctx.signal.aborted) {
    throw new RevenantError('ABORTED', 'decode aborted');
  }
}

/** MSB-first extraction of `count` bits starting at `bitOffset` in a scanline. */
function extractBits(line: Uint8Array, lineStart: number, bitOffset: number, count: number): number {
  let value = 0;
  for (let i = 0; i < count; i += 1) {
    const bit = bitOffset + i;
    const byte = line[lineStart + (bit >> 3)] ?? 0;
    value = (value << 1) | ((byte >> (7 - (bit & 7))) & 1);
  }
  return value;
}

/** PCX RLE stream: runs of 1-63 encoded as 0xC0|run followed by the value. */
function readPcxRle(bytes: Uint8Array, start: number, needed: number): Uint8Array {
  const out = new Uint8Array(needed);
  let pos = start;
  let written = 0;

  while (written < needed) {
    if (pos >= bytes.length) {
      throw new RevenantError('CORRUPT', 'PCX RLE stream ended early');
    }
    const control = bytes[pos]!;
    pos += 1;
    if ((control & 0xc0) === 0xc0) {
      const run = control & 0x3f;
      if (run === 0 || pos >= bytes.length || written + run > needed) {
        throw new RevenantError('CORRUPT', 'PCX RLE run out of range');
      }
      out.fill(bytes[pos]!, written, written + run);
      pos += 1;
      written += run;
    } else {
      out[written] = control;
      written += 1;
    }
  }
  return out;
}

interface PcxPalette {
  rgb: Uint8Array; // 256 * 3
  size: number;
}

function pcxPalette(bytes: Uint8Array, bitsPerPixel: number, planes: number): PcxPalette {
  const rgb = new Uint8Array(256 * 3);
  if (bitsPerPixel === 8) {
    const trailerStart = bytes.length - 769;
    if (trailerStart < PCX_HEADER_SIZE || bytes[trailerStart] !== 0x0c) {
      throw new RevenantError('CORRUPT', 'PCX 256-colour palette trailer missing');
    }
    rgb.set(bytes.subarray(trailerStart + 1, trailerStart + 769));
    return { rgb, size: 256 };
  }

  // 1-4 bits per pixel in total (for example 1 bpp x 4 planes EGA): 16-colour palette in the header.
  rgb.set(bytes.subarray(16, 64));
  return { rgb, size: Math.min(16, 1 << (bitsPerPixel * planes)) };
}

export async function decodePcx(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<ImageRgba>> {
  checkAbort(ctx);
  const header = readPcxHeader(bytes);
  if (header === null) {
    throw new RevenantError('CORRUPT', 'PCX header invalid or unsupported');
  }

  const { width, height, bitsPerPixel, planes } = header;
  const bytesPerLine = u16le(bytes, 66);
  // Caps before allocation: a scanline must hold the declared width (plus at most 64 bytes of
  // padding), and RLE expands each input byte pair to at most 63 bytes.
  const minBytesPerLine = Math.ceil((width * bitsPerPixel) / 8);
  if (bytesPerLine < minBytesPerLine || bytesPerLine > minBytesPerLine + 64) {
    throw new RevenantError('CORRUPT', 'PCX bytes-per-line does not match the image width');
  }
  const scanBytes = height * planes * bytesPerLine;
  if (scanBytes > Math.max(0, bytes.length - PCX_HEADER_SIZE) * 63) {
    throw new RevenantError('CORRUPT', 'PCX image data is too short for the declared size');
  }
  const scan = readPcxRle(bytes, PCX_HEADER_SIZE, scanBytes);

  const data = new Uint8Array(width * height * 4);
  const planarRgb = planes >= 3 && bitsPerPixel === 8;
  if (!planarRgb && bitsPerPixel * planes > 8) {
    throw new RevenantError('UNSUPPORTED', 'PCX plane layout is not supported');
  }
  const palette = planarRgb ? null : pcxPalette(bytes, bitsPerPixel, planes);

  for (let y = 0; y < height; y += 1) {
    checkAbort(ctx);
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if (planarRgb) {
        for (let plane = 0; plane < planes; plane += 1) {
          const lineStart = (y * planes + plane) * bytesPerLine;
          data[offset + plane] = extractBits(scan, lineStart, x * 8, 8);
        }
        data[offset + 3] = 255;
      } else {
        let index = 0;
        for (let plane = 0; plane < planes; plane += 1) {
          const lineStart = (y * planes + plane) * bytesPerLine;
          const value = extractBits(scan, lineStart, x * bitsPerPixel, bitsPerPixel);
          index |= value << (plane * bitsPerPixel);
        }
        if (index >= palette!.size) {
          throw new RevenantError('CORRUPT', 'PCX palette index out of range');
        }
        data[offset] = palette!.rgb[index * 3]!;
        data[offset + 1] = palette!.rgb[index * 3 + 1]!;
        data[offset + 2] = palette!.rgb[index * 3 + 2]!;
        data[offset + 3] = 255;
      }
    }
    if (y % 16 === 0) {
      ctx.progress(y / height, `row ${y + 1}/${height}`);
    }
  }

  ctx.progress(1, `decoded ${width}x${height}`);
  return {
    payload: { width, height, data },
    facts: {
      width,
      height,
      bitsPerPixel,
      planes,
      encoding: planarRgb ? 'planar RGB' : 'paletted',
    },
    fidelity: 'full',
    losses: planarRgb ? [] : ['palette has no alpha channel; every pixel is opaque'],
  };
}

interface TgaPaletteEntry {
  r: number;
  g: number;
  b: number;
  a: number;
}

function expand5(value: number): number {
  return (value << 3) | (value >> 2);
}

function readTgaColourEntry(bytes: Uint8Array, offset: number, bits: number): TgaPaletteEntry {
  if (bits === 15 || bits === 16) {
    const value = u16le(bytes, offset);
    return {
      r: expand5((value >> 10) & 0x1f),
      g: expand5((value >> 5) & 0x1f),
      b: expand5(value & 0x1f),
      a: 255,
    };
  }
  if (bits === 24) {
    return { b: bytes[offset]!, g: bytes[offset + 1]!, r: bytes[offset + 2]!, a: 255 };
  }
  if (bits === 32) {
    return {
      b: bytes[offset]!,
      g: bytes[offset + 1]!,
      r: bytes[offset + 2]!,
      a: bytes[offset + 3]!,
    };
  }
  throw new RevenantError('CORRUPT', 'TGA colour-map entry depth unsupported');
}

interface TgaInfo {
  firstEntry: number;
  colourMapLength: number;
  colourMapBits: number;
  width: number;
  height: number;
  depth: number;
  topOrigin: boolean;
  rightOrigin: boolean;
  palette: TgaPaletteEntry[] | null;
  dataStart: number;
}

function readTgaInfo(bytes: Uint8Array): TgaInfo {
  const header = readTgaHeader(bytes);
  if (header === null) {
    throw new RevenantError('CORRUPT', 'TGA header invalid or unsupported');
  }
  const idLength = bytes[0] ?? 0;
  const colourMapType = bytes[1] ?? 0;
  const firstEntry = u16le(bytes, 3);
  const colourMapLength = u16le(bytes, 5);
  const colourMapBits = bytes[7] ?? 0;
  const descriptor = bytes[17] ?? 0;

  let pos = TGA_HEADER_SIZE + idLength;
  if (pos > bytes.length) {
    throw new RevenantError('CORRUPT', 'TGA image ID extends past the file');
  }

  let palette: TgaPaletteEntry[] | null = null;
  if (colourMapType === 1) {
    const entryBytes = Math.ceil(colourMapBits / 8);
    const mapSize = colourMapLength * entryBytes;
    if (pos + mapSize > bytes.length) {
      throw new RevenantError('CORRUPT', 'TGA colour map extends past the file');
    }
    palette = [];
    for (let i = 0; i < colourMapLength; i += 1) {
      palette.push(readTgaColourEntry(bytes, pos + i * entryBytes, colourMapBits));
    }
    pos += mapSize;
  }

  return {
    firstEntry,
    colourMapLength,
    colourMapBits,
    width: header.width,
    height: header.height,
    depth: header.bitsPerPixel,
    topOrigin: (descriptor & 0x20) !== 0,
    rightOrigin: (descriptor & 0x10) !== 0,
    palette,
    dataStart: pos,
  };
}

function tgaPixelSize(info: TgaInfo, imageType: number): number {
  if (imageType === 1 || imageType === 9) {
    return 1;
  }
  return Math.ceil(info.depth / 8);
}

export async function decodeTga(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<ImageRgba>> {
  checkAbort(ctx);
  const info = readTgaInfo(bytes);
  const imageType = bytes[2] ?? 0;
  const totalPixels = info.width * info.height;
  const pixelSize = tgaPixelSize(info, imageType);
  const rle = imageType >= 9;
  // Length checks before allocation: raw data must be complete; an RLE packet covers at most
  // 128 pixels and needs at least 1 + pixelSize bytes.
  const available = Math.max(0, bytes.length - info.dataStart);
  if (!rle && totalPixels * pixelSize > available) {
    throw new RevenantError('CORRUPT', 'TGA pixel data truncated');
  }
  if (rle && totalPixels > Math.ceil(available / (1 + pixelSize)) * 128) {
    throw new RevenantError('CORRUPT', 'TGA RLE data is too short for the declared size');
  }
  const data = new Uint8Array(totalPixels * 4);

  let pos = info.dataStart;
  let pixel = 0;

  const writePixel = (source: number): void => {
    const fileRow = Math.floor(pixel / info.width);
    const fileCol = pixel % info.width;
    const x = info.rightOrigin ? info.width - 1 - fileCol : fileCol;
    const destRow = info.topOrigin ? fileRow : info.height - 1 - fileRow;
    const offset = (destRow * info.width + x) * 4;

    if (imageType === 1 || imageType === 9) {
      const mapIndex = (bytes[source] ?? 0) - info.firstEntry;
      if (info.palette === null || mapIndex < 0 || mapIndex >= info.palette.length) {
        throw new RevenantError('CORRUPT', 'TGA colour-map index out of range');
      }
      const entry = info.palette[mapIndex]!;
      data[offset] = entry.r;
      data[offset + 1] = entry.g;
      data[offset + 2] = entry.b;
      data[offset + 3] = entry.a;
    } else if (imageType === 3 || imageType === 11) {
      const grey = bytes[source] ?? 0;
      const alpha = info.depth === 16 ? (bytes[source + 1] ?? 255) : 255;
      data[offset] = grey;
      data[offset + 1] = grey;
      data[offset + 2] = grey;
      data[offset + 3] = alpha;
    } else if (info.depth === 15 || info.depth === 16) {
      const value = u16le(bytes, source);
      data[offset] = expand5((value >> 10) & 0x1f);
      data[offset + 1] = expand5((value >> 5) & 0x1f);
      data[offset + 2] = expand5(value & 0x1f);
      data[offset + 3] = 255;
    } else if (info.depth === 24) {
      data[offset] = bytes[source + 2] ?? 0;
      data[offset + 1] = bytes[source + 1] ?? 0;
      data[offset + 2] = bytes[source] ?? 0;
      data[offset + 3] = 255;
    } else {
      data[offset] = bytes[source + 2] ?? 0;
      data[offset + 1] = bytes[source + 1] ?? 0;
      data[offset + 2] = bytes[source] ?? 0;
      data[offset + 3] = bytes[source + 3] ?? 255;
    }
  };

  if (!rle) {
    if (pos + totalPixels * pixelSize > bytes.length) {
      throw new RevenantError('CORRUPT', 'TGA pixel data truncated');
    }
    for (pixel = 0; pixel < totalPixels; pixel += 1) {
      if (pixel % 4096 === 0) {
        checkAbort(ctx);
      }
      writePixel(pos);
      pos += pixelSize;
    }
  } else {
    while (pixel < totalPixels) {
      checkAbort(ctx);
      if (pos >= bytes.length) {
        throw new RevenantError('CORRUPT', 'TGA RLE stream ended early');
      }
      const packet = bytes[pos]!;
      pos += 1;
      const count = (packet & 0x7f) + 1;
      if (pixel + count > totalPixels) {
        throw new RevenantError('CORRUPT', 'TGA RLE packet exceeds pixel count');
      }
      if ((packet & 0x80) !== 0) {
        if (pos + pixelSize > bytes.length) {
          throw new RevenantError('CORRUPT', 'TGA RLE pixel truncated');
        }
        for (let i = 0; i < count; i += 1) {
          writePixel(pos);
          pixel += 1;
        }
        pos += pixelSize;
      } else {
        for (let i = 0; i < count; i += 1) {
          if (pos + pixelSize > bytes.length) {
            throw new RevenantError('CORRUPT', 'TGA RLE literal truncated');
          }
          writePixel(pos);
          pos += pixelSize;
          pixel += 1;
        }
      }
      ctx.progress(Math.min(1, pixel / totalPixels), `pixel ${Math.min(pixel, totalPixels)}/${totalPixels}`);
    }
  }

  const losses: string[] = [];
  if (info.depth === 15 || info.depth === 16) {
    losses.push('5-bit colour channels expanded to 8-bit; TGA 16-bit alpha bit ignored');
  }
  if (info.depth === 32) {
    losses.push('colour-managed tags and TGA extension areas are not preserved');
  }

  ctx.progress(1, `decoded ${info.width}x${info.height}`);
  return {
    payload: { width: info.width, height: info.height, data },
    facts: {
      width: info.width,
      height: info.height,
      depth: info.depth,
      encoding: rle ? 'RLE' : 'raw',
      origin: info.topOrigin ? 'top-left' : 'bottom-left',
    },
    fidelity: 'full',
    losses,
  };
}

/** Dispatches to the PCX or TGA decoder based on the structural header check. */
export async function decodeImage(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<ImageRgba>> {
  if (readPcxHeader(bytes) !== null) {
    return decodePcx(bytes, ctx);
  }
  if (readTgaHeader(bytes) !== null) {
    return decodeTga(bytes, ctx);
  }
  throw new RevenantError('CORRUPT', 'unrecognised image signature');
}
