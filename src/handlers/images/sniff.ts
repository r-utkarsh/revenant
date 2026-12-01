/**
 * @file        src/handlers/images/sniff.ts
 * @purpose     Images sniff: identifies PCX (structural header) and TGA (header structure, footer
 *              boost) with a capped extension-only fallback.
 * @layer       handlers/images (pure: reads only the probe, never throws)
 * @keyFunctions
 *   - sniff(probe: FileProbe): SniffResult[]
 * @invariants  Extension alone never exceeds 0.6; no magic → no TGA candidate unless the header is
 *              structurally sane and the extension is .tga; empty/random inputs return [].
 * @security    No network, no global state; input bytes are read-only; dimension caps keep sniff cheap.
 * @tests       src/handlers/images/sniff.test.ts
 * @spec        handler-images spec (REQ-IM-1..REQ-IM-4), blueprint §7, §8.5
 */

import type { FileProbe, SniffResult } from '../../core/types.ts';

const EXTENSION_CAP = 0.6;
const PCX_CONFIDENCE = 0.9;
const TGA_FOOTER_CONFIDENCE = 0.8;
const TGA_HEADER_CONFIDENCE = 0.6;

export const MAX_IMAGE_SIDE = 16384;
export const MAX_IMAGE_PIXELS = 64 * 1024 * 1024;

const PCX_VERSIONS = new Set([0, 2, 3, 4, 5]);
const PCX_BPP = new Set([1, 2, 4, 8]);
const TGA_TYPES = new Set([1, 2, 3, 9, 10, 11]);
const TGA_BPP = new Set([8, 15, 16, 24, 32]);
const TGA_FOOTER = 'TRUEVISION-XFILE';

const PCX_HEADER_SIZE = 128;
const TGA_HEADER_SIZE = 18;

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot === -1 || dot === name.length - 1) {
    return '';
  }
  return name.slice(dot + 1).toLowerCase();
}

function u16le(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function asciiIncludes(bytes: Uint8Array, needle: string): boolean {
  if (bytes.length < needle.length) {
    return false;
  }
  const first = needle.charCodeAt(0);
  for (let i = 0; i <= bytes.length - needle.length; i += 1) {
    if (bytes[i] !== first) {
      continue;
    }
    let match = true;
    for (let j = 1; j < needle.length; j += 1) {
      if (bytes[i + j] !== needle.charCodeAt(j)) {
        match = false;
        break;
      }
    }
    if (match) {
      return true;
    }
  }
  return false;
}

interface PcxHeaderInfo {
  width: number;
  height: number;
  bitsPerPixel: number;
  planes: number;
}

/** Structural check for a PCX header; returns null when any field is implausible. */
export function readPcxHeader(bytes: Uint8Array): PcxHeaderInfo | null {
  if (bytes.length < PCX_HEADER_SIZE) {
    return null;
  }
  if (bytes[0] !== 0x0a || !PCX_VERSIONS.has(bytes[1] ?? -1) || bytes[2] !== 1) {
    return null;
  }
  const bitsPerPixel = bytes[3] ?? 0;
  const xMin = u16le(bytes, 4);
  const yMin = u16le(bytes, 6);
  const xMax = u16le(bytes, 8);
  const yMax = u16le(bytes, 10);
  const planes = bytes[65] ?? 0;
  const bytesPerLine = u16le(bytes, 66);

  if (!PCX_BPP.has(bitsPerPixel) || planes < 1 || planes > 4 || bytesPerLine === 0) {
    return null;
  }
  if (xMax < xMin || yMax < yMin) {
    return null;
  }
  const width = xMax - xMin + 1;
  const height = yMax - yMin + 1;
  if (!withinCaps(width, height)) {
    return null;
  }
  return { width, height, bitsPerPixel, planes };
}

interface TgaHeaderInfo {
  imageType: number;
  width: number;
  height: number;
  bitsPerPixel: number;
}

/** Structural check for a TGA header; returns null when any field is implausible. */
export function readTgaHeader(bytes: Uint8Array): TgaHeaderInfo | null {
  if (bytes.length < TGA_HEADER_SIZE) {
    return null;
  }
  const colorMapType = bytes[1] ?? 0xff;
  const imageType = bytes[2] ?? 0xff;
  const colorMapLength = u16le(bytes, 5);
  const width = u16le(bytes, 12);
  const height = u16le(bytes, 14);
  const bitsPerPixel = bytes[16] ?? 0;

  if (colorMapType !== 0 && colorMapType !== 1) {
    return null;
  }
  if (!TGA_TYPES.has(imageType) || !TGA_BPP.has(bitsPerPixel)) {
    return null;
  }
  if (width === 0 || height === 0 || !withinCaps(width, height)) {
    return null;
  }
  if (colorMapLength > 256) {
    return null;
  }

  const isColorMapped = imageType === 1 || imageType === 9;
  const isTrueColour = imageType === 2 || imageType === 10;
  const isGrey = imageType === 3 || imageType === 11;

  if (isColorMapped && (colorMapType !== 1 || colorMapLength === 0 || bitsPerPixel !== 8)) {
    return null;
  }
  if (isTrueColour && (bitsPerPixel !== 15 && bitsPerPixel !== 16 && bitsPerPixel !== 24 && bitsPerPixel !== 32)) {
    return null;
  }
  if (isGrey && bitsPerPixel !== 8 && bitsPerPixel !== 16) {
    return null;
  }
  return { imageType, width, height, bitsPerPixel };
}

function withinCaps(width: number, height: number): boolean {
  return (
    width > 0 &&
    height > 0 &&
    width <= MAX_IMAGE_SIDE &&
    height <= MAX_IMAGE_SIDE &&
    width * height <= MAX_IMAGE_PIXELS
  );
}

function hasTgaFooter(tail: Uint8Array): boolean {
  return asciiIncludes(tail, TGA_FOOTER);
}

export function sniff(probe: FileProbe): SniffResult[] {
  if (probe.size === 0) {
    return [];
  }

  const ext = extensionOf(probe.name);

  const pcx = readPcxHeader(probe.head);
  if (pcx !== null) {
    return [
      {
        formatId: 'pcx',
        confidence: PCX_CONFIDENCE,
        evidence: [
          `PCX header 0x0a, version ${probe.head[1]}, RLE encoding`,
          `${pcx.width}x${pcx.height}, ${pcx.bitsPerPixel} bpp, ${pcx.planes} plane(s)`,
        ],
      },
    ];
  }

  const tga = readTgaHeader(probe.head);
  if (tga !== null) {
    if (hasTgaFooter(probe.tail)) {
      return [
        {
          formatId: 'tga',
          confidence: TGA_FOOTER_CONFIDENCE,
          evidence: [
            'TGA header fields sane',
            `TRUEVISION-XFILE footer, ${tga.width}x${tga.height}, ${tga.bitsPerPixel} bpp, type ${tga.imageType}`,
          ],
        },
      ];
    }
    if (ext === 'tga') {
      return [
        {
          formatId: 'tga',
          confidence: TGA_HEADER_CONFIDENCE,
          evidence: [
            'TGA header fields sane; no footer',
            `Extension .tga, ${tga.width}x${tga.height}, ${tga.bitsPerPixel} bpp`,
          ],
        },
      ];
    }
    return [];
  }

  if (ext === 'pcx' || ext === 'tga') {
    return [
      {
        formatId: ext,
        confidence: EXTENSION_CAP,
        evidence: [`Extension-only match: .${ext}`],
      },
    ];
  }

  return [];
}
