/**
 * @file        scripts/fixtures/writers/swf.ts
 * @purpose     Minimal but real SWF fixtures: an uncompressed FWS and a zlib CWS
 *              movie, each with a filled rectangle placed across two frames.
 * @layer       dev tooling
 * @reference   SWF header: signature(3) version(1) fileLength(4 LE); RECT is
 *              bit-packed (Nbits in 5 bits, then 4 signed fields); tags use
 *              TagCodeAndLength = (code << 6) | length, with 0x3F meaning a
 *              following UI32 length.
 */

import { deflateSync } from 'node:zlib';
import { assert, ascii, concatBytes, u16le, u32le, u8 } from '../lib.ts';
import type { GeneratedFixture } from '../lib.ts';

const STAGE_WIDTH_TWIPS = 550 * 20;
const STAGE_HEIGHT_TWIPS = 400 * 20;
const FRAME_RATE_24 = 24 << 8;

class BitWriter {
  private readonly bits: number[] = [];

  /** Writes `count` bits of a signed (two's complement) or unsigned value. */
  write(value: number, count: number): this {
    assert(Number.isInteger(value), `BitWriter.write needs an integer, got ${value}`);
    let encoded = value;
    if (encoded < 0) encoded = 2 ** count + encoded;
    assert(encoded >= 0 && encoded < 2 ** count, `value ${value} does not fit in ${count} bits`);
    for (let i = count - 1; i >= 0; i--) this.bits.push((encoded >>> i) & 1);
    return this;
  }

  toBytes(): Uint8Array {
    const out = new Uint8Array(Math.ceil(this.bits.length / 8));
    this.bits.forEach((bit, index) => {
      if (bit) out[index >> 3] |= 0x80 >> (index & 7);
    });
    return out;
  }
}

function signedBitsNeeded(min: number, max: number): number {
  for (let bits = 2; bits <= 31; bits++) {
    const low = -(2 ** (bits - 1));
    const high = 2 ** (bits - 1) - 1;
    if (min >= low && max <= high) return bits;
  }
  throw new Error(`RECT values out of range: ${min}..${max}`);
}

/** Byte-aligned RECT: Nbits(5) then Xmin, Xmax, Ymin, Ymax. */
function rect(xmin: number, xmax: number, ymin: number, ymax: number): Uint8Array {
  const nbits = signedBitsNeeded(Math.min(xmin, ymin), Math.max(xmax, ymax));
  const writer = new BitWriter();
  writer.write(nbits, 5).write(xmin, nbits).write(xmax, nbits).write(ymin, nbits).write(ymax, nbits);
  return writer.toBytes();
}

function tag(code: number, body: Uint8Array): Uint8Array {
  if (body.length < 0x3f) return concatBytes(u16le((code << 6) | body.length), body);
  return concatBytes(u16le((code << 6) | 0x3f), u32le(body.length), body);
}

/** DefineShape (tag 2): id 1, 400x200 rectangle with a solid phosphor fill. */
function defineShapeTag(): Uint8Array {
  const shapeId = u16le(1);
  const bounds = rect(0, 8000, 0, 4000);
  const styles = u8(
    1, // fill style count
    0x00, // solid fill
    0x7c, 0xff, 0xb2, // phosphor green
    0, // line style count
  );

  const records = new BitWriter();
  records.write(1, 4); // NumFillBits = 1
  records.write(0, 4); // NumLineBits = 0

  // StyleChangeRecord: move to (0,0) and select fill style 1.
  records.write(1, 1); // TypeFlag = 1
  records.write(0, 1); // StateNewStyles
  records.write(0, 1); // StateLineStyle
  records.write(1, 1); // StateFillStyle1
  records.write(0, 1); // StateFillStyle0
  records.write(1, 1); // StateMoveTo
  records.write(15, 5); // MoveBits
  records.write(0, 15); // MoveDeltaX
  records.write(0, 15); // MoveDeltaY
  records.write(1, 1); // FillStyle1 = 1

  // Four straight edges closing a 400x200 px rectangle (8000 x 4000 twips).
  const edges: Array<[number, number]> = [
    [8000, 0],
    [0, 4000],
    [-8000, 0],
    [0, -4000],
  ];
  for (const [dx, dy] of edges) {
    records.write(0, 1); // TypeFlag = 0 (edge)
    records.write(1, 1); // StraightFlag = 1
    records.write(12, 4); // NumBits = 14 - 2
    records.write(1, 1); // GeneralLineFlag = 1
    records.write(dx, 14);
    records.write(dy, 14);
  }

  // EndShapeRecord: six zero bits, byte-aligned by toBytes().
  records.write(0, 6);

  return tag(2, concatBytes(shapeId, bounds, styles, records.toBytes()));
}

/** PlaceObject2 (tag 26): place character 1 at depth 1, or move the existing one. */
function placeObjectTag(
  depth: number,
  characterId: number | null,
  translateX: number,
  translateY: number,
): Uint8Array {
  const writer = new BitWriter();
  writer.write(0, 1); // HasScale
  writer.write(0, 1); // HasRotate
  writer.write(15, 5); // NTranslateBits
  writer.write(translateX, 15);
  writer.write(translateY, 15);

  const body =
    characterId === null
      ? concatBytes(
          u8(0x05), // Move + HasMatrix
          u16le(depth),
          writer.toBytes(),
        )
      : concatBytes(
          u8(0x06), // HasCharacter + HasMatrix
          u16le(depth),
          u16le(characterId),
          writer.toBytes(),
        );

  return tag(26, body);
}

/** SetBackgroundColor (tag 9) = --bg #07080A. */
function backgroundTag(): Uint8Array {
  return tag(9, u8(0x07, 0x08, 0x0a));
}

function movieBody(): Uint8Array {
  return concatBytes(
    rect(0, STAGE_WIDTH_TWIPS, 0, STAGE_HEIGHT_TWIPS),
    u16le(FRAME_RATE_24),
    u16le(2), // frame count
    backgroundTag(),
    defineShapeTag(),
    placeObjectTag(1, 1, 2000, 2000),
    tag(1, new Uint8Array(0)), // ShowFrame
    placeObjectTag(1, null, 3000, 2500), // move the same character
    tag(1, new Uint8Array(0)), // ShowFrame
    tag(0, new Uint8Array(0)), // End
  );
}

function buildSwf(compress: boolean): Uint8Array {
  const body = movieBody();
  const totalLength = 8 + body.length;
  const header = concatBytes(
    ascii(compress ? 'CWS' : 'FWS'),
    u8(6), // version
    u32le(totalLength),
  );
  const payload = compress ? deflateSync(body) : body;
  return concatBytes(header, payload);
}

export function buildSwfFixtures(): GeneratedFixture[] {
  return [
    {
      path: 'fixtures/flash/hello-fws.swf',
      formatId: 'swf',
      bytes: buildSwf(false),
      notes:
        'Uncompressed FWS, SWF v6, 550x400 at 24fps, 2 frames: DefineShape rectangle with a ' +
        'solid phosphor fill, placed at (100,100) then moved to (150,125).',
    },
    {
      path: 'fixtures/flash/hello-cws.swf',
      formatId: 'swf',
      bytes: buildSwf(true),
      notes: 'Same movie as hello-fws.swf, zlib-compressed behind the CWS signature.',
    },
  ];
}
