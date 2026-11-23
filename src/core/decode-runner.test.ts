import { describe, it, expect, beforeEach } from 'vitest';
import { RevenantError } from './types.ts';
import type { Decoded, DecodeContext, Handler } from './types.ts';
import { DecodeRunner, type DecodeRunnerDeps } from './decode-runner.ts';

type PostedMsg = { type: string; [key: string]: unknown };

function makeDeps(overrides: Partial<DecodeRunnerDeps> = {}): DecodeRunnerDeps & {
  posts: PostedMsg[];
} {
  const posts: PostedMsg[] = [];
  return {
    getHandler: overrides.getHandler ?? (() => undefined),
    sha256Hex: overrides.sha256Hex ?? (async (bytes: Uint8Array) => 'hash-' + bytes.length),
    post: (msg: PostedMsg) => posts.push(msg),
    ...overrides,
    posts,
  };
}

function makeHandler(decodeImpl: (bytes: Uint8Array, ctx: DecodeContext) => Promise<Decoded<unknown>>): Handler {
  return {
    id: 'test-handler',
    formats: [{ id: 'test-handler', name: 'Test', software: 'Stub', extensions: ['tst'] }],
    sniff: () => [],
    decode: decodeImpl,
    View: () => null,
    exporters: [],
  };
}

describe('DecodeRunner', () => {
  let deps: ReturnType<typeof makeDeps>;
  let runner: DecodeRunner;

  beforeEach(() => {
    deps = makeDeps();
    runner = new DecodeRunner(deps);
  });

  it('posts done with sha256 on successful decode', async () => {
    const decoded: Decoded<unknown> = { payload: { ok: true }, facts: {}, fidelity: 'full', losses: [] };
    const handler = makeHandler(async () => decoded);
    deps.getHandler = () => handler;

    await runner.handle({ type: 'decode', handlerId: 'test-handler', bytes: new Uint8Array([1, 2, 3]), filename: 'x.tst' });

    const done = deps.posts.find((m: PostedMsg) => m.type === 'done');
    expect(done).toBeDefined();
    expect(done!.sha256).toBe('hash-3');
    expect(done!.decoded).toEqual(decoded);
  });

  it('computes sha256 before handler.decode runs', async () => {
    let hashDone = false;
    const sha256Hex = async () => {
      hashDone = true;
      return 'hash';
    };
    const handler = makeHandler(async () => {
      expect(hashDone).toBe(true);
      return { payload: {}, facts: {}, fidelity: 'full' as const, losses: [] };
    });
    deps = makeDeps({ getHandler: () => handler, sha256Hex });
    runner = new DecodeRunner(deps);

    await runner.handle({ type: 'decode', handlerId: 'test-handler', bytes: new Uint8Array([1]), filename: 'x.tst' });
  });

  it('sanitises filename passed to ctx', async () => {
    let seenFilename = '';
    const handler = makeHandler(async (_bytes: Uint8Array, ctx: DecodeContext) => {
      seenFilename = ctx.filename;
      return { payload: {}, facts: {}, fidelity: 'full' as const, losses: [] };
    });
    deps.getHandler = () => handler;

    await runner.handle({ type: 'decode', handlerId: 'test-handler', bytes: new Uint8Array([1]), filename: 'evil\u202Ename.tst' });

    expect(seenFilename).toBe('evilname.tst');
  });

  it('posts progress messages', async () => {
    const handler = makeHandler(async (_bytes: Uint8Array, ctx: DecodeContext) => {
      ctx.progress(0, 'start');
      ctx.progress(0.5, 'half');
      ctx.progress(1, 'done');
      return { payload: {}, facts: {}, fidelity: 'full' as const, losses: [] };
    });
    deps.getHandler = () => handler;

    await runner.handle({ type: 'decode', handlerId: 'test-handler', bytes: new Uint8Array([1]), filename: 'x.tst' });

    const progresses = deps.posts.filter((m: PostedMsg) => m.type === 'progress');
    expect(progresses.map((m) => m.fraction)).toEqual([0, 0.5, 1]);
    expect(progresses[0].note).toBe('start');
  });

  it('returns UNSUPPORTED for missing handler', async () => {
    deps.getHandler = () => undefined;

    await runner.handle({ type: 'decode', handlerId: 'missing', bytes: new Uint8Array([1]), filename: 'x.tst' });

    const err = deps.posts.find((m: PostedMsg) => m.type === 'error');
    expect(err!.code).toBe('UNSUPPORTED');
    expect(err!.message).toContain('missing');
  });

  it('returns CORRUPT when busy (second decode while first in flight)', async () => {
    let releaseDecode: () => void = () => {};
    const handler = makeHandler(async () => {
      await new Promise<void>((resolve) => { releaseDecode = resolve; });
      return { payload: {}, facts: {}, fidelity: 'full' as const, losses: [] };
    });
    deps.getHandler = () => handler;

    const first = runner.handle({ type: 'decode', handlerId: 'test-handler', bytes: new Uint8Array([1]), filename: 'x.tst' });
    await new Promise((r) => setTimeout(r, 10));
    const second = runner.handle({ type: 'decode', handlerId: 'test-handler', bytes: new Uint8Array([2]), filename: 'y.tst' });

    await second;
    const busyErr = deps.posts.find((m: PostedMsg) => m.type === 'error' && m.code === 'CORRUPT' && m.message === 'Worker is busy — only one decode at a time');
    expect(busyErr).toBeDefined();

    releaseDecode();
    await first;
  });

  it('forwards RevenantError codes from handler', async () => {
    const handler = makeHandler(async () => {
      throw new RevenantError('TOO_LARGE', 'file too big');
    });
    deps.getHandler = () => handler;

    await runner.handle({ type: 'decode', handlerId: 'test-handler', bytes: new Uint8Array([1]), filename: 'x.tst' });

    const err = deps.posts.find((m: PostedMsg) => m.type === 'error');
    expect(err!.code).toBe('TOO_LARGE');
    expect(err!.message).toBe('file too big');
  });

  it('maps unknown thrown values to CORRUPT Internal error', async () => {
    const handler = makeHandler(async () => {
      throw 'string error';
    });
    deps.getHandler = () => handler;

    await runner.handle({ type: 'decode', handlerId: 'test-handler', bytes: new Uint8Array([1]), filename: 'x.tst' });

    const err = deps.posts.find((m: PostedMsg) => m.type === 'error');
    expect(err!.code).toBe('CORRUPT');
    expect(err!.message).toBe('Internal error');
  });

  it('rejects unknown message type', async () => {
    await runner.handle({ type: 'bogus', handlerId: 'x', bytes: new Uint8Array(), filename: 'y' } as PostedMsg);

    const err = deps.posts.find((m: PostedMsg) => m.type === 'error');
    expect(err!.code).toBe('CORRUPT');
  });

  it('rejects invalid decoded output', async () => {
    const handler = makeHandler(async () => ({
      payload: {},
      facts: {},
      fidelity: 'bogus',
      losses: [],
    } as never));
    deps.getHandler = () => handler;

    await runner.handle({ type: 'decode', handlerId: 'test-handler', bytes: new Uint8Array([1]), filename: 'x.tst' });

    const err = deps.posts.find((m: PostedMsg) => m.type === 'error');
    expect(err!.code).toBe('CORRUPT');
    expect(err!.message).toBe('Internal error');
  });

  it('resets busy after error so next decode works', async () => {
    const badHandler = makeHandler(async () => {
      throw new RevenantError('CORRUPT', 'bad');
    });
    const goodHandler = makeHandler(async () => ({
      payload: {}, facts: {}, fidelity: 'full' as const, losses: [],
    }));
    deps.getHandler = (id: string) => (id === 'bad' ? badHandler : goodHandler);

    await runner.handle({ type: 'decode', handlerId: 'bad', bytes: new Uint8Array([1]), filename: 'x.tst' });
    await runner.handle({ type: 'decode', handlerId: 'good', bytes: new Uint8Array([2]), filename: 'y.tst' });

    const done = deps.posts.find((m: PostedMsg) => m.type === 'done');
    expect(done).toBeDefined();
  });

  it('abort calls controller.abort', async () => {
    let aborted = false;
    const handler = makeHandler(async (_bytes: Uint8Array, ctx: DecodeContext) => {
      ctx.signal.addEventListener('abort', () => { aborted = true; });
      await new Promise(() => {}); // never resolves — client would terminate worker
      return { payload: {}, facts: {}, fidelity: 'full' as const, losses: [] };
    });
    deps.getHandler = () => handler;

    void runner.handle({ type: 'decode', handlerId: 'test-handler', bytes: new Uint8Array([1]), filename: 'x.tst' });
    await new Promise((r) => setTimeout(r, 10));

    // abort returns immediately; does not wait for the in-flight decode
    await runner.handle({ type: 'abort' });
    await new Promise((r) => setTimeout(r, 10));

    expect(aborted).toBe(true);
  });
});
