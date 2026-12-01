/**
 * @file        src/handlers/ansi/exporters.ts
 * @purpose     Exports a decoded ANSI cell grid to modern preservation formats:
 *              Unicode TXT, SAUCE JSON and PNG.
 * @layer       handler (pure: no I/O, no network; Blob only at the Exporter interface edge)
 * @keyFunctions
 *   - toUnicodeTxt(grid: AnsiCellGrid): string
 *   - toSauceJson(decoded: Decoded<AnsiCellGrid>): string
 *   - encodePng(grid: AnsiCellGrid): Uint8Array
 *   - ansiExporters: Exporter<AnsiCellGrid>[]
 * @invariants  every export is deterministic; PNG output is a well-formed PNG (signature, IHDR, IDAT, IEND).
 * @security    exports carry no user ids, no scripts, no HTML; TXT is plain text; JSON is data only.
 * @tests       src/handlers/ansi/exporters.test.ts
 * @spec        handler-ansi spec (REQ-AN-5), blueprint §8.4, §10.2
 */

import type { Decoded, Exporter } from '../../core/types.ts';
import type { AnsiCellGrid } from './decode.ts';
import { canonicalGridJson } from './canon.ts';
import { renderGrid } from './render.ts';

const DEFAULT_COLS = 80;
const DEFAULT_ROWS = 24;

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function u32be(n: number): Uint8Array {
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

// Chunk layout: length (4) | type (4) | data | CRC over type+data (4).
function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const crc = crc32(concatBytes(typeBytes, data));
  const out = new Uint8Array(4 + 4 + data.length + 4);
  out.set(u32be(data.length), 0);
  out.set(typeBytes, 4);
  out.set(data, 8);
  out.set(u32be(crc), 8 + data.length);
  return out;
}

const MAX_STORED_BLOCK = 65535;

/** zlib stream of stored deflate blocks, each at most 65535 bytes, then Adler-32 (big-endian). */
function zlibStored(data: Uint8Array): Uint8Array {
  const blockCount = Math.max(1, Math.ceil(data.length / MAX_STORED_BLOCK));
  const out = new Uint8Array(2 + blockCount * 5 + data.length + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let o = 2;
  for (let block = 0; block < blockCount; block += 1) {
    const start = block * MAX_STORED_BLOCK;
    const end = Math.min(data.length, start + MAX_STORED_BLOCK);
    const len = end - start;
    const nlen = (~len) & 0xffff;
    out[o] = block === blockCount - 1 ? 0x01 : 0x00;
    out[o + 1] = len & 0xff;
    out[o + 2] = (len >>> 8) & 0xff;
    out[o + 3] = nlen & 0xff;
    out[o + 4] = (nlen >>> 8) & 0xff;
    out.set(data.subarray(start, end), o + 5);
    o += 5 + len;
  }
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i += 1) {
    a = (a + data[i]!) % 65521;
    b = (b + a) % 65521;
  }
  out[o] = (b >>> 8) & 0xff;
  out[o + 1] = b & 0xff;
  out[o + 2] = (a >>> 8) & 0xff;
  out[o + 3] = a & 0xff;
  return out;
}

/**
 * PNG of the art as it appears on screen: 8x16 pixels per cell from the bundled bitmap font and VGA
 * palette (8-bit RGB, non-interlaced). Same pixels as the View with iCE colours off.
 */
export function encodePng(grid: AnsiCellGrid): Uint8Array {
  const frame = renderGrid(grid);
  const { width, height } = frame;
  const ihdr = concatBytes(concatBytes(u32be(width), u32be(height)), new Uint8Array([8, 2, 0, 0, 0]));
  const raw = new Uint8Array(height * (1 + width * 3));
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (1 + width * 3);
    raw[rowOffset] = 0; // filter: none
    for (let x = 0; x < width; x += 1) {
      const src = (y * width + x) * 4;
      const p = rowOffset + 1 + x * 3;
      raw[p] = frame.data[src]!;
      raw[p + 1] = frame.data[src + 1]!;
      raw[p + 2] = frame.data[src + 2]!;
    }
  }
  const png = concatBytes(
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    concatBytes(chunk('IHDR', ihdr), concatBytes(chunk('IDAT', zlibStored(raw)), chunk('IEND', new Uint8Array(0)))),
  );
  return png;
}

/** zlib-compresses with the platform's CompressionStream; null when the platform has none. */
async function deflateZlib(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  // Not awaited before reading: the stream applies backpressure until its output is pulled.
  writer.write(data as BufferSource).catch(() => undefined);
  writer.close().catch(() => undefined);
  const reader = cs.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Same pixels as encodePng, with real deflate compression (about 100 times smaller for ANSI art).
 * Falls back to the stored-block encoder where CompressionStream is missing.
 */
export async function encodePngCompressed(grid: AnsiCellGrid): Promise<Uint8Array> {
  const frame = renderGrid(grid);
  const { width, height } = frame;
  const raw = new Uint8Array(height * (1 + width * 3));
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (1 + width * 3);
    for (let x = 0; x < width; x += 1) {
      const src = (y * width + x) * 4;
      const p = rowOffset + 1 + x * 3;
      raw[p] = frame.data[src]!;
      raw[p + 1] = frame.data[src + 1]!;
      raw[p + 2] = frame.data[src + 2]!;
    }
  }
  const idat = await deflateZlib(raw);
  if (!idat) return encodePng(grid);
  const ihdr = concatBytes(concatBytes(u32be(width), u32be(height)), new Uint8Array([8, 2, 0, 0, 0]));
  return concatBytes(
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    concatBytes(chunk('IHDR', ihdr), concatBytes(chunk('IDAT', idat), chunk('IEND', new Uint8Array(0)))),
  );
}

/** Cell grid -> Unicode text lines (one line per row; raw chars, no escape sequences). */
export function toUnicodeTxt(grid: AnsiCellGrid): string {
  const lines = grid.cells.map((row) => (row ?? []).map((c) => c.char).join(''));
  return lines.join('\n');
}

/** Decoded ANSI -> SAUCE v00.5 record JSON document (metadata fields known at decode time + grid). */
export function toSauceJson(decoded: Decoded<AnsiCellGrid>): string {
  const cols = Number(decoded.facts.cols ?? DEFAULT_COLS);
  const rows = Number(decoded.facts.rows ?? DEFAULT_ROWS);
  const record = {
    magic: 'SAUCE00',
    version: '00',
    dataType: 1,
    fileType: 1,
    tInfo1: cols,
    tInfo2: rows,
    cols,
    rows,
    fidelity: decoded.fidelity,
    losses: decoded.losses,
    grid: JSON.parse(canonicalGridJson(decoded.payload)) as AnsiCellGrid,
  };
  return JSON.stringify(record, null, 2);
}

/** All three exports for the ansi handler, wired to the frozen Exporter interface. */
export const ansiExporters: Exporter<AnsiCellGrid>[] = [
  {
    id: 'txt-unicode',
    label: 'Unicode TXT',
    mime: 'text/plain',
    extension: 'txt',
    run: async (decoded) => new Blob([toUnicodeTxt(decoded.payload)], { type: 'text/plain' }),
  },
  {
    id: 'sauce-json',
    label: 'SAUCE JSON',
    mime: 'application/json',
    extension: 'json',
    run: async (decoded) => new Blob([toSauceJson(decoded)], { type: 'application/json' }),
  },
  {
    id: 'png',
    label: 'PNG',
    mime: 'image/png',
    extension: 'png',
    run: async (decoded) => new Blob([(await encodePngCompressed(decoded.payload)) as BlobPart], { type: 'image/png' }),
  },
];
