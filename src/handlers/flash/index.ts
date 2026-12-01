/**
 * @file        src/handlers/flash/index.ts
 * @purpose     Assembles the Flash handler (sniff + decode + View + exporters) and registers it in
 *              the core handler registry.
 * @layer       handler (wires the handler pieces into the frozen src/core Handler contract)
 * @keyFunctions
 *   - flashHandler: Handler<SwfPayload>
 * @invariants  Registers exactly once per process; sniff never throws; decode is worker-safe; View
 *              plays the movie only inside the sandboxed /sandbox/flash.html frame.
 * @security    No network, no file I/O in sniff/decode; Ruffle never loads in the app document.
 * @tests       src/handlers/flash/conformance.test.ts
 * @spec        handler-flash spec (REQ-FL-1..REQ-FL-5), blueprint §7, §8.1
 */

import { register } from '../../core/registry.ts';
import type { Handler } from '../../core/types.ts';
import { sniff } from './sniff.ts';
import { decodeSwf } from './decode.ts';
import { FlashView } from './View.tsx';
import { flashExporters } from './exporters.ts';
import type { SwfPayload } from './decode.ts';

export const FLASH_HANDLER_ID = 'flash';

export const flashHandler: Handler<SwfPayload> = {
  id: FLASH_HANDLER_ID,
  formats: [
    {
      id: 'swf',
      name: 'Flash movie',
      software: 'Macromedia / Adobe Flash',
      era: [1996, 2020],
      endOfLife: 'Adobe Flash Player end-of-life on 2020-12-31',
      extensions: ['swf'],
    },
  ],
  // decode only parses the header (worker-safe); playback happens in the View's sandbox frame.
  sniff: (probe) => sniff(probe),
  decode: (bytes, ctx) => decodeSwf(bytes, ctx),
  View: FlashView,
  exporters: flashExporters,
};

register(flashHandler as unknown as Handler);
