/**
 * @file        src/handlers/flash/decode.ts
 * @purpose     Decodes SWF headers: signature, version, length, and (when possible) frame size/rate/count.
 *              CWS bodies are inflated in full (counted, not kept) to prove the zlib stream is intact;
 *              payload.bodyStatus tells the View whether the movie can be played. ZWS records a loss.
 * @layer       handlers/flash (pure: no I/O, honours ctx.signal, never swallows errors)
 * @keyFunctions
 *   - decodeSwf(bytes, ctx): Promise<Decoded<SwfPayload>>
 * @invariants  Original bytes are preserved in payload.bytes; abort checked; malformed headers throw CORRUPT.
 *              A damaged body is not an error: it decodes with bodyStatus 'corrupt' and a loss, so the
 *              original SWF can still be exported and reported.
 * @security    Inflate stops at the declared length or VERIFY_LIMIT (128 MiB) and keeps 64 bytes;
 *              all reads bounds-checked; no network.
 * @tests       src/handlers/flash/decode.test.ts
 * @spec        handler-flash spec (REQ-FL-4), blueprint §8.1
 */

import type { DecodeContext, Decoded } from '../../core/types.ts';
import { RevenantError } from '../../core/types.ts';

/**
 * Whether the movie body behind the header is intact.
 * - ok: FWS has every declared byte, or the CWS zlib stream inflated without error.
 * - corrupt: FWS is shorter than its header says, or the CWS zlib stream is truncated or invalid.
 *   The View does not start the player for a corrupt body.
 * - unverified: ZWS (LZMA is not decoded here), or a CWS body larger than VERIFY_LIMIT.
 */
export type SwfBodyStatus = 'ok' | 'corrupt' | 'unverified';

export interface SwfPayload {
  bytes: Uint8Array;
  signature: 'FWS' | 'CWS' | 'ZWS';
  version: number;
  uncompressedLength: number;
  bodyStatus: SwfBodyStatus;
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

/** A CWS body is inflated (and counted, not kept) up to this many bytes to prove it is intact. */
export const VERIFY_LIMIT = 128 * 1024 * 1024;

interface InflateCheck {
  /** First FRAME_FACT_BYTES of the inflated body (fewer if the stream gave less). */
  head: Uint8Array;
  /** Inflated bytes seen, at most `limit` plus one chunk. */
  total: number;
  /** The zlib stream threw (truncated or invalid) before `limit` bytes came out. */
  broken: boolean;
}

/**
 * Inflates a zlib stream to check it, keeping only the first FRAME_FACT_BYTES. Stops once `limit`
 * output bytes have been seen, so a header that declares gigabytes costs time up to the limit but
 * never memory. A DecompressionStream errors on truncated or invalid input, which is how a corrupt
 * body is detected. The write is not awaited first: the stream applies backpressure until read.
 */
async function inflateCheck(data: Uint8Array, limit: number, ctx: DecodeContext): Promise<InflateCheck> {
  if (typeof DecompressionStream === 'undefined') {
    throw new RevenantError('UNSUPPORTED', 'CWS decompression unavailable in this environment');
  }
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  writer.write(data as BufferSource).catch(() => undefined);
  writer.close().catch(() => undefined);

  const head = new Uint8Array(FRAME_FACT_BYTES);
  let kept = 0;
  let total = 0;
  let broken = false;
  let reported = 0;
  try {
    while (total < limit) {
      checkAbort(ctx);
      let chunk: Awaited<ReturnType<typeof reader.read>>;
      try {
        chunk = await reader.read();
      } catch {
        broken = true;
        break;
      }
      if (chunk.done) break;
      const value = chunk.value;
      if (kept < FRAME_FACT_BYTES) {
        const take = Math.min(value.length, FRAME_FACT_BYTES - kept);
        head.set(value.subarray(0, take), kept);
        kept += take;
      }
      total += value.length;
      const fraction = Math.min(1, total / limit);
      if (fraction - reported >= 0.1) {
        reported = fraction;
        ctx.progress(0.2 + 0.7 * fraction, 'checking compressed body');
      }
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
  checkAbort(ctx);
  return { head: head.subarray(0, kept), total, broken };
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
    bodyStatus: 'unverified',
  };
  const losses: string[] = [];
  const declaredBody = uncompressedLength - 8;

  let head: Uint8Array = new Uint8Array(0);
  if (sig === 'FWS') {
    head = bytes.subarray(8, Math.min(bytes.length, 8 + FRAME_FACT_BYTES));
    if (bytes.length < uncompressedLength) {
      payload.bodyStatus = 'corrupt';
      losses.push(
        `SWF body is truncated (${bytes.length} of ${uncompressedLength} declared bytes present), so the movie cannot be played`,
      );
    } else {
      payload.bodyStatus = 'ok';
    }
  } else if (sig === 'CWS') {
    const limit = Math.min(declaredBody, VERIFY_LIMIT);
    const check = await inflateCheck(bytes.subarray(8), limit, ctx);
    head = check.head;
    if (check.broken) {
      payload.bodyStatus = 'corrupt';
      losses.push('the compressed SWF body is corrupt (zlib stream is truncated or invalid), so the movie cannot be played');
    } else if (check.total < limit) {
      // The stream ended cleanly but short. Ruffle plays what is there, so this is not a block.
      payload.bodyStatus = 'ok';
      losses.push(`decompressed SWF body is ${check.total} bytes but the header declares ${declaredBody}; playback may be incomplete`);
    } else if (limit < declaredBody) {
      losses.push(`compressed SWF body checked for the first ${VERIFY_LIMIT} bytes only; the rest is unverified`);
    } else {
      payload.bodyStatus = 'ok';
    }
  } else {
    losses.push('ZWS (LZMA) frame facts not parsed in this build; playback depends on Ruffle');
  }

  if (head.length > 0) Object.assign(payload, parseFrameFacts(head));
  if (sig === 'CWS' && payload.bodyStatus === 'corrupt' && payload.frameCount === undefined) {
    losses.push('could not decompress SWF body to read frame facts (zlib stream is corrupt)');
  }
  if (payload.bodyStatus !== 'corrupt') {
    losses.push('ActionScript 3 support in Ruffle is partial; playback may differ from original Flash Player');
  }

  ctx.progress(1, 'decoded');
  // Stage size in pixels (the RECT is in twips, 20 per pixel), when the header RECT was readable.
  const stage: Record<string, number> = payload.frameSize
    ? {
        stageWidth: (payload.frameSize.xMax - payload.frameSize.xMin) / 20,
        stageHeight: (payload.frameSize.yMax - payload.frameSize.yMin) / 20,
      }
    : {};
  return {
    payload,
    facts: {
      signature: sig,
      version,
      uncompressedLength,
      ...stage,
      frameCount: payload.frameCount ?? 0,
      frameRate: payload.frameRate ?? 0,
    },
    fidelity: 'partial',
    losses,
  };
}
