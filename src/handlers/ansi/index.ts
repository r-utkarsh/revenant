/**
 * @file        src/handlers/ansi/index.ts
 * @purpose     Assembles the ANSI/BBS art handler (sniff + decode + View + exporters) and
 *              registers it in the core handler registry.
 * @layer       handler (wires the handler pieces into the frozen src/core Handler contract)
 * @keyFunctions
 *   - ansiHandler: Handler<AnsiCellGrid>
 * @invariants  Registers exactly once per process; sniff never throws; decode errors surface as RevenantError.
 * @security    No network, no file I/O in sniff/decode; file-derived strings flow through core sanitise.
 * @tests       src/handlers/ansi/conformance.test.ts
 * @spec        handler-ansi spec (REQ-AN-1..REQ-AN-5), blueprint §8.4, §10.2
 */

import { register } from '../../core/registry.ts';
import type { Handler } from '../../core/types.ts';
import { sniff } from './sniff.ts';
import { decodeAnsi } from './decode.ts';
import { AnsiView } from './View.tsx';
import { ansiExporters } from './exporters.ts';
import type { AnsiCellGrid } from './decode.ts';

export const ANSI_FORMAT_ID = 'ansi';

export const ansiHandler: Handler<AnsiCellGrid> = {
  id: 'ansi',
  formats: [
    {
      id: 'ansi',
      name: 'ANSI/BBS art',
      software: 'BBS art suites (SAUCE)',
      extensions: ['ans', 'asc', 'diz', 'nfo'],
    },
  ],
  sniff: (probe) => sniff(probe).filter((r) => r.formatId === ANSI_FORMAT_ID),
  decode: (bytes, ctx) => decodeAnsi(bytes, ctx),
  View: AnsiView,
  exporters: ansiExporters,
};

register(ansiHandler as unknown as Handler);
