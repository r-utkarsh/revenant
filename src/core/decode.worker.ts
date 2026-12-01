// Web worker for decoding. Wires decode-runner.ts to the postMessage bus.
//
// Main → Worker: { type: 'decode', handlerId, bytes (transferred), filename }
//                { type: 'abort' }
// Worker → Main: { type: 'progress', fraction, note? }
//                { type: 'done', decoded, sha256 }
//                { type: 'error', code, message }
// Cancel: main posts { type: 'abort' }

// Import handlers for their side-effect (register()). Currently all stubs.
import '../handlers/index.ts';
import { DecodeRunner } from './decode-runner.ts';
import { sha256Hex } from './hash.ts';
import { getHandler } from './registry.ts';
import { validateToWorker } from './worker-messages.ts';

const runner = new DecodeRunner({
  getHandler,
  sha256Hex,
  post: (msg) => self.postMessage(msg),
});

self.onmessage = async (event: MessageEvent) => {
  let msg;
  try {
    msg = validateToWorker(event.data);
  } catch {
    self.postMessage({ type: 'error', code: 'CORRUPT', message: 'Malformed decode request' });
    return;
  }
  await runner.handle(msg);
};
