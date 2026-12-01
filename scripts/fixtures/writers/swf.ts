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

/** Bytes of the zlib stream kept in corrupt-cws.swf: header (2) plus the first 10 deflate bytes. */
export const CORRUPT_ZLIB_BYTES = 12;

/**
 * hello-cws.swf with its zlib stream cut after CORRUPT_ZLIB_BYTES. The 8-byte header is intact and
 * still declares the full uncompressed length, so the file sniffs as SWF but cannot be inflated.
 */
function buildCorruptCws(): Uint8Array {
  const whole = buildSwf(true);
  assert(whole.length > 8 + CORRUPT_ZLIB_BYTES, 'hello-cws.swf is too small to truncate');
  return whole.slice(0, 8 + CORRUPT_ZLIB_BYTES);
}

/** Stage colour of purple-stage.swf; the browser test counts pixels of this colour. */
export const PURPLE_STAGE_RGB = [0x80, 0x20, 0xc0] as const;

/** One-frame FWS movie whose only content is a purple SetBackgroundColor: a render check. */
function buildPurpleStage(): Uint8Array {
  const body = concatBytes(
    rect(0, 320 * 20, 0, 240 * 20),
    u16le(12 << 8), // 12 fps
    u16le(1), // frame count
    tag(9, u8(...PURPLE_STAGE_RGB)), // SetBackgroundColor
    tag(1, new Uint8Array(0)), // ShowFrame
    tag(0, new Uint8Array(0)), // End
  );
  return concatBytes(ascii('FWS'), u8(6), u32le(8 + body.length), body);
}

export function buildSwfFixtures(): GeneratedFixture[] {
  return [
    {
      path: 'fixtures/flash/corrupt-cws.swf',
      formatId: 'swf',
      bytes: buildCorruptCws(),
      notes:
        `Valid CWS header (v6, declared length of hello-cws.swf) followed by only the first ${CORRUPT_ZLIB_BYTES} bytes ` +
        'of its zlib stream. Must decode as bodyStatus corrupt and never start the player.',
    },
    {
      path: 'fixtures/flash/purple-stage.swf',
      formatId: 'swf',
      bytes: buildPurpleStage(),
      notes: 'Uncompressed FWS, SWF v6, 320x240 at 12fps, 1 frame: SetBackgroundColor #8020C0 only. Render check for the sandboxed player.',
    },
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

/**
 * Builds the harness-only, single-frame static rendering baseline.
 * This is deliberately separate from buildSwfFixtures() so the existing
 * FWS/CWS fixture bytes and manifest inputs remain unchanged.
 */
export function buildStaticVisualSwfFixture(): Uint8Array {
  const shapeId = u16le(1);
  const shapeBounds = rect(0, 2240, 0, 1600);
  const styles = u8(1, 0x00, 0xff, 0x60, 0x00, 0);
  const records = new BitWriter();
  records.write(1, 4).write(0, 4);
  records.write(0, 1).write(0, 1).write(0, 1).write(1, 1).write(0, 1).write(1, 1);
  records.write(11, 5).write(0, 11).write(0, 11).write(1, 1);
  const edges: Array<[number, number]> = [[2240, 0], [0, 1600], [-2240, 0], [0, -1600]];
  for (const [dx, dy] of edges) {
    records.write(1, 1).write(1, 1).write(11, 4).write(1, 1).write(dx, 13).write(dy, 13);
  }
  records.write(0, 6);
  const shape = tag(2, concatBytes(shapeId, shapeBounds, styles, records.toBytes()));

  const placementMatrix = new BitWriter();
  placementMatrix.write(0, 1).write(0, 1).write(10, 5).write(480, 10).write(400, 10);
  const placement = tag(26, concatBytes(u8(0x06), u16le(1), u16le(1), placementMatrix.toBytes()));
  const body = concatBytes(
    rect(0, 3200, 0, 2400),
    u16le(FRAME_RATE_24),
    u16le(1),
    tag(9, u8(8, 16, 32)),
    shape,
    placement,
    tag(1, new Uint8Array(0)),
    tag(0, new Uint8Array(0)),
  );
  return concatBytes(ascii('FWS'), u8(6), u32le(8 + body.length), body);
}

interface Avm1ProbeSpec {
  id: string;
  url: string;
  target?: string;
  operation: 'geturl2-load-vars' | 'geturl';
}

function avm1LongAction(opcode: number, operand: Uint8Array): Uint8Array {
  return concatBytes(u8(opcode), u16le(operand.length), operand);
}

function avm1PushString(value: string): Uint8Array {
  return avm1LongAction(0x96, concatBytes(u8(0), ascii(value), u8(0)));
}

function avm1Trace(value: string): Uint8Array {
  return concatBytes(avm1PushString(value), u8(0x26));
}

function avm1ProbeMovie(spec: Avm1ProbeSpec): Uint8Array {
  const markerBefore = avm1Trace(`${spec.id}:before`);
  const markerAfter = avm1Trace(`${spec.id}:after`);
  let operation: Uint8Array;
  if (spec.operation === 'geturl2-load-vars') {
    // Push URL, resolve the root movie object, then ActionGetURL2 GET + LoadVariablesFlag.
    // The pinned interpreter has a TODO for complete flag support; browser outcome remains empirical.
    operation = concatBytes(
      avm1PushString(spec.url),
      avm1PushString('_root'),
      u8(0x1c),
      avm1LongAction(0x9a, u8(0x81)),
    );
  } else {
    if (spec.target === undefined) throw new Error(`${spec.id} ActionGetURL target is required`);
    operation = avm1LongAction(0x83, concatBytes(ascii(spec.url), u8(0), ascii(spec.target), u8(0)));
  }
  const actions = concatBytes(markerBefore, operation, markerAfter, u8(0));
  const doAction = tag(12, actions);
  const body = concatBytes(
    rect(0, 160 * 20, 0, 120 * 20),
    u16le(FRAME_RATE_24),
    u16le(1),
    doAction,
    tag(1, new Uint8Array(0)),
    tag(0, new Uint8Array(0)),
  );
  return concatBytes(ascii('FWS'), u8(6), u32le(8 + body.length), body);
}

/** Builds self-authored, controlled AVM1 probe movies for the disposable browser harness only. */
export function buildAvm1SecurityProbeFixtures(): GeneratedFixture[] {
  const probes: Avm1ProbeSpec[] = [
    {
      id: 'NET-01',
      url: 'http://127.0.0.1:8791/probe/avm1-net-01?token=net01-7f3c',
      operation: 'geturl2-load-vars',
    },
    {
      id: 'NAV-01',
      url: 'http://127.0.0.1:8791/probe/avm1-nav-01?token=nav01-5a91',
      target: '_top',
      operation: 'geturl',
    },
    {
      id: 'POP-01',
      url: 'http://127.0.0.1:8791/probe/avm1-pop-01?token=pop01-c284',
      target: '_blank',
      operation: 'geturl',
    },
  ];
  return probes.map(probe => ({
    path: `spike/ruffle-isolation/fixtures/probes/${probe.id.toLowerCase()}.swf`,
    formatId: 'swf',
    bytes: avm1ProbeMovie(probe),
    notes: `${probe.id} self-authored SWF v6 AVM1 security probe for the disposable harness; loopback destination only.`,
  }));
}
