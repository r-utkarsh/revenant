// Worker client — runs on the main thread, owns the Worker instance and watchdog.
// Every inbound message is validated; only RevenantError ever reaches the UI.

import type { Decoded } from './types.ts';
import { RevenantError } from './types.ts';
import { validateFromWorker } from './worker-messages.ts';

const WATCHDOG_MS = 20_000;   // REQ-6: 20 second watchdog
const ABORT_GRACE_MS = 1_000; // Hard-terminate if worker doesn't reply to abort within 1 s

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

function recreateWorker(): void {
  worker?.terminate();
  worker = workerFactory();
}

export async function decodeInWorker(req: DecodeRequest): Promise<DecodeResult> {
  if (busy) {
    throw new RevenantError(
      'CORRUPT',
      'Worker is busy — only one decode at a time',
    );
  }
  busy = true;

  try {
    return await new Promise<DecodeResult>((resolve, reject) => {
      const wk = getWorker();
      let settled = false;

      const onMessage = (e: MessageEvent) => {
        let msg;
        try {
          msg = validateFromWorker(e.data);
        } catch {
          if (!settled) {
            settled = true;
            cleanup();
            reject(new RevenantError('CORRUPT', 'Malformed worker message'));
          }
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

      const onError = () => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new RevenantError('CORRUPT', 'Worker crashed'));
        }
      };

      const watchdog = setTimeout(() => {
        if (settled) return;
        wk.terminate();
        recreateWorker();
        settled = true;
        cleanup();
        reject(new RevenantError('ABORTED', 'Worker timed out'));
      }, WATCHDOG_MS);

      let abortGrace: ReturnType<typeof setTimeout> | null = null;
      const onAbort = () => {
        if (settled) return;
        wk.postMessage({ type: 'abort' });
        abortGrace = setTimeout(() => {
          if (settled) return;
          wk.terminate();
          recreateWorker();
          settled = true;
          cleanup();
          reject(new RevenantError('ABORTED', 'Worker abort timed out'));
        }, ABORT_GRACE_MS);
      };

      function cleanup() {
        wk.removeEventListener('message', onMessage);
        wk.removeEventListener('error', onError);
        req.signal.removeEventListener('abort', onAbort);
        clearTimeout(watchdog);
        if (abortGrace) clearTimeout(abortGrace);
      }

      wk.addEventListener('message', onMessage);
      wk.addEventListener('error', onError);
      req.signal.addEventListener('abort', onAbort, { once: true });

      wk.postMessage(
        {
          type: 'decode',
          handlerId: req.handlerId,
          bytes: req.bytes,
          filename: req.filename,
        },
        [req.bytes.buffer],
      );
    });
  } finally {
    busy = false;
  }
}
