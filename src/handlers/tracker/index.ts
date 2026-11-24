/**
 * @file        src/handlers/tracker/index.ts
 * @purpose     Assembles the tracker handler (sniff + decode + View + exporters) and registers it in
 *              the core handler registry.
 * @layer       handler (wires the handler pieces into the frozen src/core Handler contract)
 * @keyFunctions
 *   - trackerHandler: Handler<TrackerModule>
 * @invariants  Registers exactly once per process; sniff never throws; decode errors surface as
 *              RevenantError and are never swallowed.
 * @security    No network, no file I/O in sniff/decode; sample names are plain text.
 * @tests       src/handlers/tracker/conformance.test.ts
 * @spec        handler-tracker spec (REQ-TR-1..REQ-TR-5), blueprint §7, §8.3
 */

import { register } from '../../core/registry.ts';
import type { Handler } from '../../core/types.ts';
import { sniff } from './sniff.ts';
import { decodeMod } from './decode.ts';
import { TrackerView } from './View.tsx';
import { trackerExporters } from './exporters.ts';
import type { TrackerModule } from './decode.ts';

export const TRACKER_HANDLER_ID = 'tracker';

export const trackerHandler: Handler<TrackerModule> = {
  id: TRACKER_HANDLER_ID,
  formats: [
    {
      id: 'mod',
      name: 'ProTracker module',
      software: 'ProTracker / Amiga trackers',
      extensions: ['mod'],
    },
  ],
  sniff: (probe) => sniff(probe),
  decode: (bytes, ctx) => decodeMod(bytes, ctx),
  View: TrackerView,
  exporters: trackerExporters,
};

register(trackerHandler as unknown as Handler);
