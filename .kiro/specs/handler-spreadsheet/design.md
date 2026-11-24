# handler-spreadsheet — Design

## Overview

The spreadsheet handler identifies and decodes legacy spreadsheet formats:
SYLK (SLK) text and dBASE III (DBF) binary. WK1 is deferred per blueprint cut order.

## Sniffing

- SLK: head starts with `ID;P` (4 bytes, offset 0) → confidence 0.8.
- DBF: head byte 0 is 0x03 (dBASE III) → confidence 0.8.
- Extension-only (`.slk`/`.dbf`, no signature) → confidence 0.6, capped at 0.6.
- Extension alone never above 0.6 (contract rule).
- 0.9 requires signature + structural check; not attempted here (deferred if needed).

## Decode

- SLK: parse text records (C, D, E, F, Y, X range tokens) into a cell grid:
  `{ row, col, value, type }`. Return `Decoded<Grid>` with `fidelity: 'full'`
  and honest `losses` (e.g. formulas not evaluated, formatting dropped).
- DBF: parse header (version, record count, field descriptors) and records into
  a cell grid. Return `Decoded<Grid>`.
- Honour `ctx.signal`; call `ctx.progress`; throw `RevenantError('CORRUPT')` on
  malformed input; `RevenantError('ABORTED')` on abort.
- Structured-clone friendly payload.

## View

- React component rendering a `<table>` grid with header row and cell values.
- Shows `Decoded<Grid>` payload.

## Exporters

- CSV: `id: 'csv'`, `label: 'CSV (sheet 1)'`, `mime: 'text/csv'`,
  `extension: 'csv'`. Runs decoded grid to a CSV blob.

## Module files

- `src/handlers/spreadsheet/index.ts` — assembles `Handler<Grid>`, calls `register`.
- `src/handlers/spreadsheet/sniff.ts` — `sniff(probe): SniffResult[]`.
- `src/handlers/spreadsheet/decode.ts` — `decode(bytes, ctx): Promise<Decoded<Grid>>`.
- `src/handlers/spreadsheet/View.tsx` — table renderer.
- `src/handlers/spreadsheet/exporters.ts` — CSV exporter.
- Tests: `sniff.test.ts`, `decode.test.ts`, `exporters.test.ts` (+ golden per fixture).
