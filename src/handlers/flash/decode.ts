/**
 * @file        src/handlers/flash/decode.ts
 * @purpose     Decodes SWF headers: signature, version, length, and (when possible) frame size/rate/count.
 *              CWS payloads are inflated with zlib to read frame facts; ZWS records an honest loss.
 * @layer       handlers/flash (pure: no I/O, honours ctx.signal, never swallows errors)
 * @keyFunctions
 *   - decodeSwf(bytes, ctx): Promise<Decoded<SwfPayload>>
 * @invariants  Original bytes are preserved in payload.bytes; abort checked; malformed headers throw CORRUPT.
 * @security    Decompression bounded to declared uncompressed length; all reads bounds-checked; no network.
 * @tests       src/handlers/flash/decode.test.ts
 * @spec        handler-flash spec (REQ-FL-4), blueprint §8.1
 */

import type { DecodeContext, Decoded } from '../../core/types.ts';
import { RevenantError } from '../../core/types.ts';

export interface SwfPayload {
  bytes: Uint8Array;
  signature: 'FWS' | 'CWS' | 'ZWS';
  version: number;
  uncompressedLength: number;
  frameSize?: { xMin: number; xMax: number; yMin: number; yMax: number };
  frameRate?: number;
  frameCount?: number;
}

const SIGNATURES = new Set(['FWS', 'CWS', 'ZWS']);

function u32le(bytes: Uint8Array, off: number): number {
  return ((bytes[off] ?? 0) | ((bytes[off + 1] ?? 0) << 8) | ((bytes[off + 2] ?? 0) << 16) | ((bytes[off + 3] ?? 0) << 24)) >>> 0;
}

function u16le(bytes: Uint8Array, off: number): number {
  return (bytes[off] ?? 0) | ((bytes[off + 1] ?? 0) << 8);
}

function checkAbort(ctx: DecodeContext): void {
  if (ctx.signal.aborted) throw new RevenantError('ABORTED', 'decode aborted');
}

/** Frame facts need the RECT (at most 17 bytes) plus rate and count: 64 bytes is plenty. */
const FRAME_FACT_BYTES = 64;

/**
 * Inflates only the first `limit` bytes of a zlib stream, then cancels it, so a CWS header
 * that declares gigabytes cannot make us allocate them. The write is not awaited before reading:
 * a DecompressionStream applies backpressure until its readable side is pulled.
 */
async function inflatePrefix(data: Uint8Array, limit: number, ctx: DecodeContext): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new RevenantError('UNSUPPORTED', 'CWS decompression unavailable in this environment');
  }
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  writer.write(data as BufferSource).catch(() => undefined);
  writer.close().catch(() => undefined);

  const out = new Uint8Array(limit);
  let total = 0;
  try {
    while (total < limit) {
      checkAbort(ctx);
      const { done, value } = await reader.read();
      if (done) break;
      const take = Math.min(value.length, limit - total);
      out.set(value.subarray(0, take), total);
      total += take;
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
  return out.subarray(0, total);
}

function readRect(bytes: Uint8Array, offset: number): { rect: SwfPayload['frameSize']; next: number } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset] ?? 0;
  const nbits = first >> 3;
  const totalBits = 5 + 4 * nbits;
  const totalBytes = Math.ceil(totalBits / 8);
  if (offset + totalBytes > bytes.length) return null;

  let bitPos = 5;
  const readBits = (count: number): number => {
    let value = 0;
    for (let i = 0; i < count; i += 1) {
      const byteIndex = offset + Math.floor(bitPos / 8);
      const bitIndex = 7 - (bitPos % 8);
      const bit = ((bytes[byteIndex] ?? 0) >> bitIndex) & 1;
      value = (value << 1) | bit;
      bitPos += 1;
    }
    // sign extend
    if (count > 0 && (value & (1 << (count - 1))) !== 0) {
      value -= 1 << count;
    }
    return value;
  };

  const xMin = readBits(nbits);
  const xMax = readBits(nbits);
  const yMin = readBits(nbits);
  const yMax = readBits(nbits);
  return { rect: { xMin, xMax, yMin, yMax }, next: offset + totalBytes };
}

function parseFrameFacts(body: Uint8Array): Pick<SwfPayload, 'frameSize' | 'frameRate' | 'frameCount'> {
  const rect = readRect(body, 0);
  if (!rect) return {};
  const off = rect.next;
  if (off + 4 > body.length) return { frameSize: rect.rect };
  const frameRateRaw = u16le(body, off);
  const frameRate = frameRateRaw / 256;
  const frameCount = u16le(body, off + 2);
  return { frameSize: rect.rect, frameRate, frameCount };
}

export async function decodeSwf(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<SwfPayload>> {
  checkAbort(ctx);
  if (bytes.length < 8) throw new RevenantError('CORRUPT', 'SWF header too small');

  const sig = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0);
  if (!SIGNATURES.has(sig)) throw new RevenantError('CORRUPT', 'not an SWF signature');
  const version = bytes[3] ?? 0;
  const uncompressedLength = u32le(bytes, 4);
  if (version === 0 || uncompressedLength < 8) throw new RevenantError('CORRUPT', 'SWF header invalid');

  ctx.progress(0.2, 'parsing header');

  const payload: SwfPayload = {
    bytes,
    signature: sig as SwfPayload['signature'],
    version,
    uncompressedLength,
  };
  const losses: string[] = [];

  try {
    let body: Uint8Array;
    if (sig === 'FWS') {
      body = bytes.subarray(8);
    } else if (sig === 'CWS') {
      body = await inflatePrefix(bytes.subarray(8), Math.min(FRAME_FACT_BYTES, Math.max(0, uncompressedLength - 8)), ctx);
    } else {
      body = new Uint8Array(0);
      losses.push('ZWS (LZMA) frame facts not parsed in this build; playback depends on Ruffle');
    }
    if (body.length > 0) {
      Object.assign(payload, parseFrameFacts(body));
    }
  } catch (err) {
    if (err instanceof RevenantError) throw err;
    // A corrupt zlib stream only costs the frame facts; playback still gets the original bytes.
    losses.push('could not decompress SWF body to read frame facts (zlib stream is corrupt)');
  }

  losses.push('ActionScript 3 support in Ruffle is partial; playback may differ from original Flash Player');
  losses.push('the movie plays in a sandboxed frame with networking, scripting and URL opening disabled');

  ctx.progress(1, 'decoded');
  return {
    payload,
    facts: {
      signature: sig,
      version,
      uncompressedLength,
      frameCount: payload.frameCount ?? 0,
      frameRate: payload.frameRate ?? 0,
    },
    fidelity: 'partial',
    losses,
  };
}
