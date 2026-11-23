/**
 * @file        scripts/fixtures/writers/tga.ts
 * @purpose     TGA fixtures: raw 24-bit top-left, RLE 24-bit bottom-left, and an
 *              8-bit colour-mapped image, all with the TRUEVISION-XFILE footer.
 * @layer       dev tooling
 * @reference   TGA header is 18 bytes: idLength, colourMapType, imageType,
 *              colour-map spec (5), x/y origin, width, height, pixelDepth,
 *              descriptor (bit 5 = top origin). Footer is 26 bytes.
 */

import { ascii, assert, concatBytes, u32le, u8 } from '../lib.ts';
import type { GeneratedFixture } from '../lib.ts';
import { motifRole, PALETTE256, ROLE_TO_RGB, type Rgb } from './pixels.ts';

const FOOTER = concatBytes(
  u32le(0), // extension area offset
  u32le(0), // developer area offset
  ascii('TRUEVISION-XFILE.'),
  u8(0),
);

function tgaHeader(options: {
  imageType: number;
  width: number;
  height: number;
  pixelDepth: number;
  descriptor: number;
  colourMap?: Rgb[];
}): Uint8Array {
  const colourMap = options.colourMap;
  const header = new Uint8Array(18);
  header[1] = colourMap ? 1 : 0; // colour map type
  header[2] = options.imageType;
  if (colourMap) {
    header[3] = 0; // first entry index (u16le)
    header[4] = 0;
    header[5] = colourMap.length & 0xff; // colour map length (u16le)
    header[6] = (colourMap.length >>> 8) & 0xff;
    header[7] = 24; // entry size, bits
  }
  header[12] = options.width & 0xff;
  header[13] = (options.width >>> 8) & 0xff;
  header[14] = options.height & 0xff;
  header[15] = (options.height >>> 8) & 0xff;
  header[16] = options.pixelDepth;
  header[17] = options.descriptor;
  return header;
}

/** TGA colour map / pixel order is BGR, not RGB. */
function bgr(pixel: Rgb): number[] {
  return [pixel.b, pixel.g, pixel.r];
}

function tgaRle(pixels: Uint8Array, pixelSize: number): Uint8Array {
  const count = pixels.length / pixelSize;
  const same = (a: number, b: number): boolean => {
    for (let k = 0; k < pixelSize; k++) {
      if (pixels[a * pixelSize + k] !== pixels[b * pixelSize + k]) return false;
    }
    return true;
  };
  const out: number[] = [];
  let i = 0;
  while (i < count) {
    let run = 1;
    while (i + run < count && run < 128 && same(i, i + run)) run++;
    if (run > 1) {
      out.push(0x80 | (run - 1));
      for (let k = 0; k < pixelSize; k++) out.push(pixels[i * pixelSize + k]);
      i += run;
      continue;
    }
    let raw = 1;
    while (i + raw < count && raw < 128 && !(i + raw + 1 < count && same(i + raw, i + raw + 1))) {
      raw++;
    }
    out.push(raw - 1);
    for (let p = 0; p < raw; p++) {
      for (let k = 0; k < pixelSize; k++) out.push(pixels[(i + p) * pixelSize + k]);
    }
    i += raw;
  }
  return u8(...out);
}

function buildTrueColour(
  width: number,
  height: number,
  descriptor: number,
  rle: boolean,
): Uint8Array {
  const pixelSize = 3;
  const pixels = new Uint8Array(width * height * pixelSize);
  for (let fileRow = 0; fileRow < height; fileRow++) {
    const y = (descriptor & 0x20) !== 0 ? fileRow : height - 1 - fileRow;
    for (let x = 0; x < width; x++) {
      const offset = (fileRow * width + x) * pixelSize;
      const [b, g, r] = bgr(ROLE_TO_RGB[motifRole(x, y, width, height)]);
      pixels[offset] = b;
      pixels[offset + 1] = g;
      pixels[offset + 2] = r;
    }
  }
  assert(pixels.length === width * height * 3, 'TGA true-colour buffer size mismatch');
  return concatBytes(
    tgaHeader({
      imageType: rle ? 10 : 2,
      width,
      height,
      pixelDepth: 24,
      descriptor,
    }),
    rle ? tgaRle(pixels, pixelSize) : pixels,
    FOOTER,
  );
}

function buildPaletted(width: number, height: number): Uint8Array {
  const colourMap = PALETTE256;
  const mapBytes = new Uint8Array(colourMap.length * 3);
  colourMap.forEach((entry, index) => {
    const [b, g, r] = bgr(entry);
    mapBytes[index * 3] = b;
    mapBytes[index * 3 + 1] = g;
    mapBytes[index * 3 + 2] = r;
  });

  const indices = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const role = motifRole(x, y, width, height);
      indices[y * width + x] = role === 0 ? 0 : role === 1 ? 1 : role === 2 ? 2 : role === 3 ? 3 : 4;
    }
  }

  return concatBytes(
    tgaHeader({
      imageType: 1,
      width,
      height,
      pixelDepth: 8,
      descriptor: 0x20,
      colourMap,
    }),
    mapBytes,
    indices,
    FOOTER,
  );
}

export function buildTgaFixtures(): GeneratedFixture[] {
  return [
    {
      path: 'fixtures/images/bones-raw.tga',
      formatId: 'tga',
      bytes: buildTrueColour(64, 48, 0x20, false),
      notes: '64x48, type 2 uncompressed true colour, 24bpp, top-left origin, TRUEVISION-XFILE footer.',
    },
    {
      path: 'fixtures/images/bones-rle.tga',
      formatId: 'tga',
      bytes: buildTrueColour(48, 48, 0x00, true),
      notes: '48x48, type 10 RLE true colour, 24bpp, bottom-left origin (row order flipped on disk).',
    },
    {
      path: 'fixtures/images/bones-paletted.tga',
      formatId: 'tga',
      bytes: buildPaletted(48, 32),
      notes: '48x32, type 1 colour-mapped, 8bpp indices, 256-entry 24bpp colour map, top-left origin.',
    },
  ];
}
