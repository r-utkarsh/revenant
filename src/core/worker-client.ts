// Worker client — runs on the main thread, owns the Worker instance and watchdog.
// Every inbound message is validated; only RevenantError ever reaches the UI.

import type { Decoded } from './types.ts';
import { RevenantError } from './types.ts';
import { validateFromWorker } from './worker-messages.ts';

const WATCHDOG_MS = 20_000;   // REQ-6: 20 second watchdog

export interface DecodeRequest {
  handlerId: string;
  bytes: Uint8Array;        // transferred (not copied) to the worker
  filename: string;
  onProgress(fraction: number, note?: string): void;
  signal: AbortSignal;      // from the caller (UI cancel button)
}

export interface DecodeResult {
  decoded: Decoded<unknown>;
  sha256: string;           // computed by worker before posting 'done'
}

export type WorkerFactory = () => Worker;

let workerFactory: WorkerFactory = () =>
  new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' });

/** Inject a mock Worker factory for tests. */
export function setWorkerFactory(factory: WorkerFactory): void {
  workerFactory = factory;
}

let worker: Worker | null = null;
let busy = false;

/** Reset module state between tests. */
export function resetForTesting(): void {
  busy = false;
  worker?.terminate();
  worker = null;
}

function getWorker(): Worker {
  if (!worker) {
    worker = workerFactory();
  }
  return worker;
}

/**
 * Drops the current worker; the next decode creates a fresh one. Creating it here instead would let
 * a worker that fails while loading report that error before anyone listens, and the next decode
 * would then wait for the full watchdog.
 */
function recreateWorker(): void {
  worker?.terminate();
  worker = null;
}

export async function decodeInWorker(req: DecodeRequest): Promise<DecodeResult> {
  if (busy) {
    throw new RevenantError(
      'CORRUPT',
      'Worker is busy — only one decode at a time',
    );
  }
  if (req.signal.aborted) {
    throw new RevenantError('ABORTED', 'Decode cancelled');
  }
  busy = true;

  try {
    return await new Promise<DecodeResult>((resolve, reject) => {
      let wk: Worker;
      try {
        wk = getWorker();
      } catch {
        reject(new RevenantError('UNSUPPORTED', 'This browser could not start the decoder'));
        return;
      }
      let settled = false;

      /**
       * Settles the request and, when the worker may still be busy or confused, replaces it so
       * a late reply can never resolve the next request and the next decode never sees "busy".
       */
      const fail = (error: RevenantError, replaceWorker: boolean) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (replaceWorker) recreateWorker();
        reject(error);
      };

      const onMessage = (e: MessageEvent) => {
        let msg;
        try {
          msg = validateFromWorker(e.data);
        } catch {
          fail(new RevenantError('CORRUPT', 'Malformed worker message'), true);
          return;
        }

        if (msg.type === 'progress') {
          if (!settled) {
            req.onProgress(msg.fraction, msg.note);
          }
        } else if (msg.type === 'done') {
          settled = true;
          cleanup();
          resolve({ decoded: msg.decoded, sha256: msg.sha256 });
        } else if (msg.type === 'error') {
          settled = true;
          cleanup();
          reject(new RevenantError(msg.code, msg.message));
        }
      };

      const onError = () => fail(new RevenantError('CORRUPT', 'Worker crashed'), true);

      const watchdog = setTimeout(
        () => fail(new RevenantError('ABORTED', 'Decoding took longer than 20 seconds and was stopped'), true),
        WATCHDOG_MS,
      );

      // Cancel is immediate: tell the worker, then replace it. Handlers that never yield could
      // otherwise keep the old worker busy and block the next decode.
      const onAbort = () => {
        if (settled) return;
        wk.postMessage({ type: 'abort' });
        fail(new RevenantError('ABORTED', 'Decode cancelled'), true);
      };

      function cleanup() {
        wk.removeEventListener('message', onMessage);
        wk.removeEventListener('error', onError);
        wk.removeEventListener('messageerror', onError);
        req.signal.removeEventListener('abort', onAbort);
        clearTimeout(watchdog);
      }

      wk.addEventListener('message', onMessage);
      wk.addEventListener('error', onError);
      wk.addEventListener('messageerror', onError);
      req.signal.addEventListener('abort', onAbort, { once: true });

      // Transfer a standalone buffer: transferring a view's shared parent would detach the caller's data.
      const whole = req.bytes.byteOffset === 0 && req.bytes.byteLength === req.bytes.buffer.byteLength;
      const bytes = whole ? req.bytes : req.bytes.slice();
      try {
        wk.postMessage(
          { type: 'decode', handlerId: req.handlerId, bytes, filename: req.filename },
          [bytes.buffer],
        );
      } catch {
        fail(new RevenantError('CORRUPT', 'The file could not be sent to the decoder'), true);
      }
    });
  } finally {
    busy = false;
  }
}
