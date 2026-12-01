import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  decodeInWorker,
  resetForTesting,
  setWorkerFactory,
  type DecodeRequest,
} from './worker-client.ts';

// ---------------------------------------------------------------------------
// Mock Worker factory
// ---------------------------------------------------------------------------

type MockWorkerMsg = { type: string; [key: string]: unknown };

function makeMockWorker(): {
  worker: {
    postMessage: (msg: MockWorkerMsg, transfer?: unknown[]) => void;
    addEventListener: (
      type: string,
      listener: (e: { data: unknown }) => void,
    ) => void;
    removeEventListener: (type: string, listener: unknown) => void;
    terminate: () => void;
  };
  postedToWorker: MockWorkerMsg[];
  simulateMessage: (msg: MockWorkerMsg) => void;
  simulateError: () => void;
  terminateCalled: boolean;
} {
  const postedToWorker: MockWorkerMsg[] = [];
  const messageListeners = new Set<(e: { data: unknown }) => void>();
  const errorListeners = new Set<() => void>();
  let terminateCalled = false;

  const worker = {
    postMessage: (msg: MockWorkerMsg) => {
      postedToWorker.push(msg);
    },
    addEventListener: (type: string, listener: (e: { data: unknown }) => void) => {
      if (type === 'message') messageListeners.add(listener);
      if (type === 'error') errorListeners.add(listener as unknown as () => void);
    },
    removeEventListener: (_type: string, listener: unknown) => {
      messageListeners.delete(listener as (e: { data: unknown }) => void);
    },
    terminate: () => {
      terminateCalled = true;
    },
  };

  return {
    worker,
    postedToWorker,
    simulateMessage: (msg: MockWorkerMsg) => {
      for (const listener of messageListeners) {
        listener({ data: msg });
      }
    },
    simulateError: () => {
      for (const listener of errorListeners) listener();
    },
    get terminateCalled() {
      return terminateCalled;
    },
  };
}

const SHA256 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('decodeInWorker', () => {
  let mock: ReturnType<typeof makeMockWorker>;

  beforeEach(() => {
    resetForTesting();
    mock = makeMockWorker();
    setWorkerFactory(() => mock.worker as unknown as Worker);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const baseRequest: DecodeRequest = {
    handlerId: 'test-handler',
    bytes: new Uint8Array([1, 2, 3]),
    filename: 'test.tst',
    onProgress: vi.fn(),
    signal: new AbortController().signal,
  };

  it('returns done with decoded and sha256', async () => {
    const req = { ...baseRequest };
    const promise = decodeInWorker(req);

    mock.simulateMessage({
      type: 'done',
      decoded: { payload: {}, facts: {}, fidelity: 'full', losses: [] },
      sha256: SHA256,
    });

    const result = await promise;
    expect(result.sha256).toBe(SHA256);
    expect(result.decoded.fidelity).toBe('full');
  });

  it('forwards progress to onProgress', async () => {
    const req = { ...baseRequest, onProgress: vi.fn() };
    const promise = decodeInWorker(req);

    mock.simulateMessage({ type: 'progress', fraction: 0.5, note: 'half' });
    mock.simulateMessage({
      type: 'done',
      decoded: { payload: {}, facts: {}, fidelity: 'full', losses: [] },
      sha256: SHA256,
    });

    await promise;
    expect(req.onProgress).toHaveBeenCalledWith(0.5, 'half');
  });

  it('rejects with RevenantError on worker error', async () => {
    const req = { ...baseRequest };
    const promise = decodeInWorker(req);

    mock.simulateMessage({ type: 'error', code: 'TOO_LARGE', message: 'file too big' });

    await expect(promise).rejects.toMatchObject({
      code: 'TOO_LARGE',
      message: 'file too big',
    });
  });

  it('rejects with RevenantError CORRUPT on malformed message', async () => {
    const req = { ...baseRequest };
    const promise = decodeInWorker(req);

    mock.simulateMessage({ type: 'bogus' });

    await expect(promise).rejects.toMatchObject({
      code: 'CORRUPT',
      message: 'Malformed worker message',
    });
  });

  it('rejects with RevenantError CORRUPT on worker crash', async () => {
    const req = { ...baseRequest };
    const promise = decodeInWorker(req);

    mock.simulateError();

    await expect(promise).rejects.toMatchObject({
      code: 'CORRUPT',
      message: 'Worker crashed',
    });
  });

  it('after a crash, the next decode gets a fresh worker created when that decode starts', async () => {
    const workers = [makeMockWorker(), makeMockWorker()];
    let created = 0;
    setWorkerFactory(() => workers[created++]!.worker as unknown as Worker);

    const first = decodeInWorker({ ...baseRequest, bytes: new Uint8Array([1]) });
    workers[0]!.simulateError();
    await expect(first).rejects.toMatchObject({ code: 'CORRUPT' });
    expect(workers[0]!.terminateCalled).toBe(true);
    // No replacement is created ahead of time, so a worker that fails while loading cannot
    // report its error before anyone listens.
    expect(created).toBe(1);

    const second = decodeInWorker({ ...baseRequest, bytes: new Uint8Array([2]) });
    expect(created).toBe(2);
    workers[1]!.simulateMessage({
      type: 'done',
      decoded: { payload: null, facts: {}, fidelity: 'full', losses: [] },
      sha256: SHA256,
    });
    await expect(second).resolves.toMatchObject({ sha256: SHA256 });
  });

  it('rejects busy when a decode is already in flight', async () => {
    const req1 = { ...baseRequest };
    const req2 = { ...baseRequest, bytes: new Uint8Array([4, 5]) };

    const p1 = decodeInWorker(req1);
    await expect(decodeInWorker(req2)).rejects.toMatchObject({
      code: 'CORRUPT',
      message: 'Worker is busy — only one decode at a time',
    });

    // Resolve the first, then the slot is free
    mock.simulateMessage({
      type: 'done',
      decoded: { payload: {}, facts: {}, fidelity: 'full', losses: [] },
      sha256: SHA256,
    });
    await p1;
  });

  it('honours caller abort', async () => {
    const controller = new AbortController();
    const req = { ...baseRequest, signal: controller.signal };
    const promise = decodeInWorker(req);

    controller.abort();

    // The client posted {type:'abort'} to the mock worker synchronously
    expect(mock.postedToWorker.some((m) => m.type === 'abort')).toBe(true);

    // The mock worker doesn't reply to abort, so the 1s grace fires
    await expect(promise).rejects.toMatchObject({
      code: 'ABORTED',
    });
  }, 5000);

  it('transfers bytes in postMessage', async () => {
    const req = { ...baseRequest };
    const promise = decodeInWorker(req);

    const posted = mock.postedToWorker[0];
    expect(posted.type).toBe('decode');
    expect(posted.handlerId).toBe('test-handler');
    expect(posted.filename).toBe('test.tst');
    expect(posted.bytes).toBeInstanceOf(Uint8Array);

    mock.simulateMessage({
      type: 'done',
      decoded: { payload: {}, facts: {}, fidelity: 'full', losses: [] },
      sha256: SHA256,
    });
    await promise;
  });

  it('resets busy after settle so next decode works', async () => {
    const req1 = { ...baseRequest };
    const p1 = decodeInWorker(req1);

    mock.simulateMessage({
      type: 'done',
      decoded: { payload: {}, facts: {}, fidelity: 'full', losses: [] },
      sha256: SHA256,
    });
    await p1;

    const req2 = { ...baseRequest, bytes: new Uint8Array([9]) };
    const p2 = decodeInWorker(req2);
    mock.simulateMessage({
      type: 'done',
      decoded: { payload: {}, facts: {}, fidelity: 'full', losses: [] },
      sha256: SHA256,
    });
    const result = await p2;
    expect(result.sha256).toBe(SHA256);
  });
});
