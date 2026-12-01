/**
 * @file        scripts/fixtures/writers/pcx.ts
 * @purpose     PCX fixtures: 8bpp with 256-colour trailer palette and 4bpp with a
 *              header palette, both RLE encoded.
 * @layer       dev tooling
 * @reference   PCX header is 128 bytes: manufacturer 0x0A, version 5, encoding 1,
 *              bitsPerPixel, xmin/ymin/xmax/ymax, dpi, 16-colour map at 16,
 *              planes at 65, bytesPerLine at 66, palette info at 68.
 */

import { assert, concatBytes, u8 } from '../lib.ts';
import type { GeneratedFixture } from '../lib.ts';
import {
  motifRole,
  PALETTE16,
  PALETTE256,
  ROLE_TO_16,
  ROLE_TO_256,
  type Rgb,
} from './pixels.ts';

function setU16(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >>> 8) & 0xff;
}

/** PCX run-length encoding: runs of 2-63 repeat, literals >= 0xC0 are escaped. */
function rleEncode(line: Uint8Array): number[] {
  const out: number[] = [];
  let i = 0;
  while (i < line.length) {
    let run = 1;
    while (i + run < line.length && line[i + run] === line[i] && run < 63) run++;
    if (run > 1) {
      out.push(0xc0 | run, line[i]);
      i += run;
    } else {
      const value = line[i];
      if (value >= 0xc0) out.push(0xc1, value);
      else out.push(value);
      i++;
    }
  }
  return out;
}

export interface PcxOptions {
  width: number;
  height: number;
  bitsPerPixel: 4 | 8;
  palette: Rgb[];
  indexAt(x: number, y: number): number;
}

export function buildPcx(options: PcxOptions): Uint8Array {
  const { width, height, bitsPerPixel, palette, indexAt } = options;
  assert(width > 0 && height > 0, 'PCX dimensions must be positive');
  assert(width <= 4096 && height <= 4096, 'PCX fixture dimensions out of range');

  const rawBytesPerLine = Math.ceil((width * bitsPerPixel) / 8);
  const bytesPerLine = rawBytesPerLine % 2 === 0 ? rawBytesPerLine : rawBytesPerLine + 1;

  const header = new Uint8Array(128);
  header[0] = 0x0a; // manufacturer
  header[1] = 5; // version 5
  header[2] = 1; // RLE encoding
  header[3] = bitsPerPixel;
  setU16(header, 4, 0); // xmin
  setU16(header, 6, 0); // ymin
  setU16(header, 8, width - 1); // xmax
  setU16(header, 10, height - 1); // ymax
  setU16(header, 12, 72); // hDPI
  setU16(header, 14, 72); // vDPI
  if (bitsPerPixel === 4) {
    assert(palette.length === 16, '4bpp PCX needs a 16-colour palette');
    for (let i = 0; i < 16; i++) {
      const { r, g, b } = palette[i];
      header[16 + i * 3] = r;
      header[17 + i * 3] = g;
      header[18 + i * 3] = b;
    }
  }
  header[64] = 0; // reserved
  header[65] = 1; // one plane
  setU16(header, 66, bytesPerLine);
  setU16(header, 68, 1); // palette info: colour
  setU16(header, 70, width); // hScreenSize
  setU16(header, 72, height); // vScreenSize

  const data: number[] = [];
  for (let y = 0; y < height; y++) {
    const line = new Uint8Array(bytesPerLine);
    if (bitsPerPixel === 8) {
      for (let x = 0; x < width; x++) {
        const index = indexAt(x, y);
        assert(index >= 0 && index <= 255, `PCX index out of range at ${x},${y}`);
        line[x] = index;
      }
    } else {
      for (let x = 0; x < width; x++) {
        const index = indexAt(x, y);
        assert(index >= 0 && index <= 15, `4bpp PCX index out of range at ${x},${y}`);
        if ((x & 1) === 0) line[x >> 1] |= (index & 0x0f) << 4;
        else line[x >> 1] |= index & 0x0f;
      }
    }
    data.push(...rleEncode(line));
  }

  const parts: Uint8Array[] = [header, u8(...data)];
  if (bitsPerPixel === 8) {
    const trailer = new Uint8Array(769);
    trailer[0] = 0x0c;
    for (let i = 0; i < 256; i++) {
      const { r, g, b } = palette[i];
      trailer[1 + i * 3] = r;
      trailer[2 + i * 3] = g;
      trailer[3 + i * 3] = b;
    }
    parts.push(trailer);
  }
  return concatBytes(...parts);
}

export function buildPcxFixtures(): GeneratedFixture[] {
  const eightBit = buildPcx({
    width: 64,
    height: 48,
    bitsPerPixel: 8,
    palette: PALETTE256,
    indexAt: (x, y) => ROLE_TO_256[motifRole(x, y, 64, 48)],
  });
  const fourBit = buildPcx({
    width: 48,
    height: 32,
    bitsPerPixel: 4,
    palette: PALETTE16,
    indexAt: (x, y) => ROLE_TO_16[motifRole(x, y, 48, 32)],
  });

  return [
    {
      path: 'fixtures/images/bones-8bit.pcx',
      formatId: 'pcx',
      bytes: eightBit,
      notes: '64x48, 8bpp, 1 plane, RLE, 256-colour palette in the 0x0C trailer. Crypt motif.',
    },
    {
      path: 'fixtures/images/bones-4bit.pcx',
      formatId: 'pcx',
      bytes: fourBit,
      notes: '48x32, 4bpp, 1 plane, RLE, 16-colour EGA palette in the 128-byte header.',
    },
  ];
}
