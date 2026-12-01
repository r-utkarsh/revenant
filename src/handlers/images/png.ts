/**
 * @file        src/handlers/images/png.ts
 * @purpose     Minimal deterministic PNG writer for RGBA image payloads (8-bit RGBA, non-interlaced,
 *              stored-deflate zlib blocks so no compression library is needed).
 * @layer       handlers/images (pure: no I/O, no clock, no randomness)
 * @keyFunctions
 *   - encodeRgbaPng(image: ImageRgba): Uint8Array
 * @invariants  Output is a well-formed PNG (signature, IHDR, IDAT, IEND); same image → same bytes;
 *              zlib blocks are at most 65535 bytes so large images stay valid.
 * @security    No metadata, no text chunks, no user data beyond pixels; bounded by the decoder caps.
 * @tests       src/handlers/images/exporters.test.ts
 * @spec        handler-images spec (REQ-IM-6), blueprint §8.5, §10.2
 */

import type { ImageRgba } from './decode.ts';

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_STORED_BLOCK = 65535;

function concatBytes(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function u32be(n: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

function makeCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = makeCrcTable();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ data[i]!) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const typeBytes = new TextEncoder().encode(type);
  // PNG spec 5.3: the CRC covers the chunk type and data, not the length field.
  const crc = crc32(concatBytes(typeBytes, data));
  return concatBytes(u32be(data.length), typeBytes, data, u32be(crc));
}

/** zlib stream with stored (uncompressed) deflate blocks, each at most 65535 bytes. */
function zlibStored(data: Uint8Array): Uint8Array<ArrayBuffer> {
  const blockCount = Math.max(1, Math.ceil(data.length / MAX_STORED_BLOCK));
  const parts: Uint8Array[] = [new Uint8Array([0x78, 0x01])];

  for (let block = 0; block < blockCount; block += 1) {
    const start = block * MAX_STORED_BLOCK;
    const end = Math.min(data.length, start + MAX_STORED_BLOCK);
    const len = end - start;
    const nlen = (~len) & 0xffff;
    const header = new Uint8Array([
      block === blockCount - 1 ? 0x01 : 0x00,
      len & 0xff,
      (len >>> 8) & 0xff,
      nlen & 0xff,
      (nlen >>> 8) & 0xff,
    ]);
    parts.push(header, data.subarray(start, end));
  }

  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i += 1) {
    a = (a + data[i]!) % 65521;
    b = (b + a) % 65521;
  }
  parts.push(new Uint8Array([(b >>> 8) & 0xff, b & 0xff, (a >>> 8) & 0xff, a & 0xff]));
  return concatBytes(...parts);
}

/** Encodes an RGBA payload as an 8-bit RGBA PNG with no ancillary chunks. */
export function encodeRgbaPng(image: ImageRgba): Uint8Array<ArrayBuffer> {
  const { width, height, data } = image;
  const ihdr = concatBytes(
    u32be(width),
    u32be(height),
    new Uint8Array([8, 6, 0, 0, 0]), // bit depth 8, colour type 6 (RGBA)
  );

  const stride = width * 4;
  const raw = new Uint8Array(height * (1 + stride));
  for (let row = 0; row < height; row += 1) {
    const rowOffset = row * (1 + stride);
    raw[rowOffset] = 0; // filter: none
    raw.set(data.subarray(row * stride, row * stride + stride), rowOffset + 1);
  }

  return concatBytes(
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlibStored(raw)),
    chunk('IEND', new Uint8Array(0)),
  );
}
