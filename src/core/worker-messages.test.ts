import { describe, it, expect } from 'vitest';
import {
  validateToWorker,
  validateFromWorker,
  validateDecoded,
} from './worker-messages.ts';
import type { Decoded, Fidelity, RevenantError } from './types.ts';

describe('validateToWorker', () => {
  it('accepts an abort message', () => {
    expect(validateToWorker({ type: 'abort' })).toEqual({ type: 'abort' });
  });

  it('accepts a decode message', () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const result = validateToWorker({
      type: 'decode',
      handlerId: 'flash',
      bytes,
      filename: 'movie.swf',
    });
    expect(result).toEqual({ type: 'decode', handlerId: 'flash', bytes, filename: 'movie.swf' });
  });

  it('caps long strings', () => {
    const bytes = new Uint8Array([1]);
    const result = validateToWorker({
      type: 'decode',
      handlerId: 'x'.repeat(500),
      bytes,
      filename: 'y'.repeat(500) + '.swf',
    } as { type: 'decode'; handlerId: string; bytes: Uint8Array; filename: string });
    expect((result as { handlerId: string }).handlerId.length).toBe(256);
    expect((result as { filename: string }).filename.length).toBe(256);
  });

  it('rejects non-objects', () => {
    expect(() => validateToWorker(null)).toThrow(/not an object/);
    expect(() => validateToWorker('abort')).toThrow(/not an object/);
    expect(() => validateToWorker(42)).toThrow(/not an object/);
  });

  it('rejects unknown type', () => {
    expect(() => validateToWorker({ type: 'bogus' })).toThrow(/unknown type/);
  });

  it('rejects decode with empty handlerId', () => {
    expect(() =>
      validateToWorker({ type: 'decode', handlerId: '', bytes: new Uint8Array(), filename: 'x.swf' }),
    ).toThrow(/handlerId/);
  });

  it('rejects decode with non-Uint8Array bytes', () => {
    expect(() =>
      validateToWorker({ type: 'decode', handlerId: 'h', bytes: 'not-bytes' as unknown as Uint8Array, filename: 'x.swf' }),
    ).toThrow(/Uint8Array/);
  });
});

describe('validateFromWorker', () => {
  it('accepts progress', () => {
    expect(validateFromWorker({ type: 'progress', fraction: 0 })).toEqual({
      type: 'progress',
      fraction: 0,
    });
    expect(validateFromWorker({ type: 'progress', fraction: 0.5, note: 'halfway' })).toEqual({
      type: 'progress',
      fraction: 0.5,
      note: 'halfway',
    });
    expect(validateFromWorker({ type: 'progress', fraction: 1 })).toEqual({
      type: 'progress',
      fraction: 1,
    });
  });

  it('accepts done', () => {
    const decoded: Decoded<unknown> = {
      payload: { ok: true },
      facts: { size: 10 },
      fidelity: 'full',
      losses: [],
    };
    const result = validateFromWorker({
      type: 'done',
      decoded,
      sha256: 'a'.repeat(64),
    });
    expect(result).toEqual({ type: 'done', decoded, sha256: 'a'.repeat(64) });
  });

  it('accepts error', () => {
    const result = validateFromWorker({
      type: 'error',
      code: 'CORRUPT',
      message: 'bad header',
    });
    expect(result).toEqual({ type: 'error', code: 'CORRUPT', message: 'bad header' });
  });

  it('rejects non-objects', () => {
    expect(() => validateFromWorker(null)).toThrow(/not an object/);
    expect(() => validateFromWorker([1, 2])).toThrow(/not an object/);
  });

  it('rejects unknown type', () => {
    expect(() => validateFromWorker({ type: 'bogus' })).toThrow(/unknown type/);
  });

  it('rejects progress fraction out of range', () => {
    expect(() => validateFromWorker({ type: 'progress', fraction: -0.1 })).toThrow(/fraction/);
    expect(() => validateFromWorker({ type: 'progress', fraction: 1.1 })).toThrow(/fraction/);
    expect(() => validateFromWorker({ type: 'progress', fraction: NaN })).toThrow(/fraction/);
    expect(() => validateFromWorker({ type: 'progress', fraction: Infinity })).toThrow(/fraction/);
  });

  it('rejects done with bad decoded', () => {
    expect(() =>
      validateFromWorker({ type: 'done', decoded: 'not-object' as unknown, sha256: 'a'.repeat(64) }),
    ).toThrow(/decoded/);
  });

  it('rejects done with bad sha256', () => {
    expect(() =>
      validateFromWorker({ type: 'done', decoded: {}, sha256: 'not-hex' }),
    ).toThrow(/sha256/);
    expect(() =>
      validateFromWorker({ type: 'done', decoded: {}, sha256: 'a'.repeat(63) }),
    ).toThrow(/sha256/);
  });

  it('rejects error with bad code', () => {
    expect(() =>
      validateFromWorker({ type: 'error', code: 'NOT-A-CODE' as unknown as RevenantError['code'], message: 'x' }),
    ).toThrow(/code/);
  });

  it('rejects error with empty message', () => {
    expect(() =>
      validateFromWorker({ type: 'error', code: 'CORRUPT', message: '' }),
    ).toThrow(/message/);
  });
});

describe('validateDecoded', () => {
  it('accepts a valid decoded payload', () => {
    const decoded: Decoded<unknown> = {
      payload: { x: 1 },
      facts: { frames: 100 },
      fidelity: 'partial',
      losses: ['audio'],
    };
    expect(validateDecoded(decoded)).toEqual(decoded);
  });

  it('rejects non-objects', () => {
    expect(() => validateDecoded(null)).toThrow(/not an object/);
    expect(() => validateDecoded(42)).toThrow(/not an object/);
  });

  it('rejects bad fidelity', () => {
    expect(() =>
      validateDecoded({ payload: {}, facts: {}, fidelity: 'bogus' as unknown as Fidelity, losses: [] }),
    ).toThrow(/fidelity/);
  });

  it('rejects bad facts', () => {
    expect(() =>
      validateDecoded({
        payload: {},
        facts: 'not-object' as unknown as Record<string, string | number>,
        fidelity: 'full',
        losses: [],
      }),
    ).toThrow(/facts/);
  });

  it('rejects bad losses', () => {
    expect(() =>
      validateDecoded({ payload: {}, facts: {}, fidelity: 'full', losses: ['ok', 123 as unknown as string] }),
    ).toThrow(/losses/);
  });
});
