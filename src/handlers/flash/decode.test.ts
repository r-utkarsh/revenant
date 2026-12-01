/**
 * @file        src/handlers/flash/decode.test.ts
 * @purpose     Tests for SWF decode: header facts, CWS decompression for frame facts, abort and corrupt.
 * @covers      src/handlers/flash/decode.ts
 * @spec        handler-flash spec (REQ-FL-4), blueprint §8.1
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeSwf } from './decode.ts';
import type { SwfPayload } from './decode.ts';
import type { DecodeContext } from '../../core/types.ts';

const FWS = readFileSync(resolve(process.cwd(), 'fixtures/flash/hello-fws.swf'));
const CWS = readFileSync(resolve(process.cwd(), 'fixtures/flash/hello-cws.swf'));
const CORRUPT_CWS = readFileSync(resolve(process.cwd(), 'fixtures/flash/corrupt-cws.swf'));

function makeCtx(filename: string, signal?: AbortSignal): DecodeContext {
  return { signal: signal ?? new AbortController().signal, progress: (): void => {}, filename };
}

describe('flash decode', () => {
  it('decodes FWS header facts', async () => {
    const decoded = await decodeSwf(FWS, makeCtx('hello-fws.swf'));
    const p = decoded.payload as SwfPayload;
    expect(p.signature).toBe('FWS');
    expect(p.version).toBe(6);
    expect(p.uncompressedLength).toBe(97);
    expect(p.frameCount).toBeTypeOf('number');
    expect(decoded.facts.version).toBe(6);
    expect(decoded.facts.signature).toBe('FWS');
    // 11000 x 8000 twips in the header RECT = 550 x 400 px.
    expect(decoded.facts.stageWidth).toBe(550);
    expect(decoded.facts.stageHeight).toBe(400);
  });

  it('decodes CWS and extracts frame facts from decompressed body', async () => {
    const decoded = await decodeSwf(CWS, makeCtx('hello-cws.swf'));
    const p = decoded.payload as SwfPayload;
    expect(p.signature).toBe('CWS');
    expect(p.version).toBe(6);
    expect(p.frameCount).toBeTypeOf('number');
  });

  it('marks intact FWS and CWS bodies ok and does not list the sandbox as a loss', async () => {
    for (const [bytes, name] of [[FWS, 'hello-fws.swf'], [CWS, 'hello-cws.swf']] as const) {
      const decoded = await decodeSwf(bytes, makeCtx(name));
      expect(decoded.payload.bodyStatus).toBe('ok');
      expect(decoded.losses.join(' ')).not.toMatch(/sandbox/);
      expect(decoded.losses.join(' ')).not.toMatch(/corrupt|truncated/);
    }
  });

  it('decodes a truncated CWS (corrupt-cws.swf) as a corrupt body instead of throwing', async () => {
    const decoded = await decodeSwf(CORRUPT_CWS, makeCtx('corrupt-cws.swf'));
    const p = decoded.payload as SwfPayload;
    expect(p.signature).toBe('CWS');
    expect(p.version).toBe(6);
    expect(p.uncompressedLength).toBe(97);
    expect(p.bodyStatus).toBe('corrupt');
    expect(decoded.fidelity).toBe('partial');
    expect(decoded.losses.some((l) => l.includes('compressed SWF body is corrupt'))).toBe(true);
    expect(decoded.losses.some((l) => l.includes('could not decompress SWF body to read frame facts'))).toBe(true);
    // The original bytes stay available for the "Original SWF" export.
    expect(Array.from(p.bytes)).toEqual(Array.from(CORRUPT_CWS));
  });

  it('decodes an FWS shorter than its declared length as a corrupt body', async () => {
    const decoded = await decodeSwf(FWS.subarray(0, 40), makeCtx('short.swf'));
    expect(decoded.payload.bodyStatus).toBe('corrupt');
    expect(decoded.losses.some((l) => l.includes('truncated (40 of 97'))).toBe(true);
  });

  it('treats ZWS bodies as unverified', async () => {
    const zws = FWS.slice();
    zws[0] = 0x5a; // 'Z'
    const decoded = await decodeSwf(zws, makeCtx('lzma.swf'));
    expect(decoded.payload.bodyStatus).toBe('unverified');
  });

  it('throws CORRUPT for invalid signature', async () => {
    await expect(decodeSwf(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]), makeCtx('bad.swf'))).rejects.toMatchObject({
      code: 'CORRUPT',
    });
  });

  it('throws ABORTED when the caller aborts', async () => {
    const c = new AbortController();
    c.abort();
    await expect(decodeSwf(FWS, makeCtx('hello-fws.swf', c.signal))).rejects.toMatchObject({ code: 'ABORTED' });
  });
});
