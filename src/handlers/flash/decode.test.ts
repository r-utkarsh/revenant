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
  });

  it('decodes CWS and extracts frame facts from decompressed body', async () => {
    const decoded = await decodeSwf(CWS, makeCtx('hello-cws.swf'));
    const p = decoded.payload as SwfPayload;
    expect(p.signature).toBe('CWS');
    expect(p.version).toBe(6);
    expect(p.frameCount).toBeTypeOf('number');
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
