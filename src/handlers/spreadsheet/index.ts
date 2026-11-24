/**
 * @file        src/handlers/spreadsheet/index.ts
 * @purpose     Assembles the spreadsheet handler (sniff + decode + View + exporters) and
 *              registers it in the core handler registry.
 * @layer       handler (wires the handler pieces into the frozen src/core Handler contract)
 * @keyFunctions
 *   - spreadsheetHandler: Handler<Grid>
 * @invariants  Registers exactly once per process; sniff never throws; decode errors surface as RevenantError.
 * @security    No network, no file I/O in sniff/decode; file-derived strings stay plain text.
 * @tests       src/handlers/spreadsheet/conformance.test.ts
 * @spec        handler-spreadsheet spec (REQ-SS-1..REQ-SS-6), blueprint §8.2, §10.2
 */

import { register } from '../../core/registry.ts';
import type { Handler } from '../../core/types.ts';
import { sniff } from './sniff.ts';
import { decodeSpreadsheet } from './decode.ts';
import { SpreadsheetView } from './View.tsx';
import { spreadsheetExporters } from './exporters.ts';
import type { Grid } from './decode.ts';

export const SPREADSHEET_HANDLER_ID = 'spreadsheet';

export const spreadsheetHandler: Handler<Grid> = {
  id: SPREADSHEET_HANDLER_ID,
  formats: [
    {
      id: 'slk',
      name: 'SYLK spreadsheet',
      software: 'Multiplan / early Microsoft Excel',
      extensions: ['slk'],
    },
    {
      id: 'dbf',
      name: 'dBASE III database',
      software: 'dBASE III',
      extensions: ['dbf'],
    },
  ],
  sniff: (probe) => sniff(probe),
  decode: (bytes, ctx) => decodeSpreadsheet(bytes, ctx),
  View: SpreadsheetView,
  exporters: spreadsheetExporters,
};

register(spreadsheetHandler as unknown as Handler);
