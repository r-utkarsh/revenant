// Decode runner — pure, testable worker logic with no DOM dependencies.
// Owns the busy flag and AbortController lifecycle. One decode at a time.
//
// Usage:
//   const runner = new DecodeRunner({ getHandler, sha256Hex, post });
//   await runner.handle({ type: 'decode', handlerId, bytes, filename });
//   await runner.handle({ type: 'abort' });

import type { DecodeContext, Handler } from './types.ts';
import { RevenantError } from './types.ts';
import { validateDecoded } from './worker-messages.ts';
import { sanitiseFilename } from './sanitise.ts';

export interface DecodeRunnerDeps {
  getHandler: (id: string) => Handler | undefined;
  sha256Hex: (bytes: Uint8Array) => Promise<string>;
  post: (msg: { type: string; [key: string]: unknown }) => void;
}

const INTERNAL_ERROR_MESSAGE = 'Internal error';

export class DecodeRunner {
  private busy = false;
  private controller: AbortController | null = null;

  constructor(private readonly deps: DecodeRunnerDeps) {}

  async handle(msg: { type: string; [key: string]: unknown }): Promise<void> {
    if (msg.type === 'abort') {
      // Abort any in-flight decode. The running promise will observe the signal.
      this.controller?.abort();
      return;
    }
    if (msg.type !== 'decode') {
      this.deps.post({ type: 'error', code: 'CORRUPT', message: 'Unknown message type' });
      return;
    }
    if (this.busy) {
      this.deps.post({
        type: 'error',
        code: 'CORRUPT',
        message: 'Worker is busy — only one decode at a time',
      });
      return;
    }

    const handlerId = msg.handlerId as string;
    const handler = this.deps.getHandler(handlerId);
    if (!handler) {
      this.deps.post({
        type: 'error',
        code: 'UNSUPPORTED',
        message: `No handler registered for '${handlerId}'`,
      });
      return;
    }

    this.busy = true;
    this.controller = new AbortController();

    try {
      // Hash the exact original bytes before any handler runs (REQ-8).
      const sha256 = await this.deps.sha256Hex(msg.bytes as Uint8Array);
      const filename = sanitiseFilename(msg.filename as string);

      const ctx: DecodeContext = {
        signal: this.controller.signal,
        progress: (fraction, note) => {
          // Clamp: one out-of-range value from a handler must not fail the whole decode.
          if (!Number.isFinite(fraction)) return;
          const clamped = Math.min(1, Math.max(0, fraction));
          this.deps.post({ type: 'progress', fraction: clamped, note });
        },
        filename,
      };

      try {
        const decoded = await handler.decode(msg.bytes as Uint8Array, ctx);
        const validated = validateDecoded(decoded);
        this.deps.post({ type: 'done', decoded: validated, sha256 });
      } catch (err) {
        if (err instanceof RevenantError) {
          this.deps.post({ type: 'error', code: err.code, message: err.message });
        } else {
          this.deps.post({ type: 'error', code: 'CORRUPT', message: INTERNAL_ERROR_MESSAGE });
        }
      }
    } catch {
      // sha256Hex or sanitiseFilename threw unexpectedly.
      this.deps.post({ type: 'error', code: 'CORRUPT', message: INTERNAL_ERROR_MESSAGE });
    } finally {
      this.busy = false;
      this.controller = null;
    }
  }
}
