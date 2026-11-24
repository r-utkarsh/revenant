# handler-spreadsheet — Tasks

Order is binding. Each task names the requirement it satisfies and the test that proves it.
Tick a task only when `npm run typecheck`, `npm run lint` and `npm test` pass.

**Status: complete.** Work package C2 of the blueprint (WK1 split out as C2b, deferred).

---

- [x] **T1 — spreadsheet sniff** (REQ-SS-1, REQ-SS-2, REQ-SS-3, REQ-SS-4)
  - `src/handlers/spreadsheet/sniff.ts`: `sniff(probe)`.
  - SLK `ID;P` magic → `[{ formatId: 'slk', confidence: 0.8, evidence }]`.
  - DBF 0x03 header → `[{ formatId: 'dbf', confidence: 0.8, evidence }]`.
  - Extension-only `.slk`/`.dbf` → confidence 0.6.
  - Empty / 1-byte / random / plain-text → `[]`.
  - **Test:** `src/handlers/spreadsheet/sniff.test.ts` (7 tests).

- [x] **T2 — spreadsheet decode (SLK + DBF)** (REQ-SS-5)
  - Parse SLK text records into cell grid; return `Decoded<Grid>`.
  - Parse dBASE III header/field descriptors + fixed-width records (CP437 text), header row + records.
  - Honour `ctx.signal`, call `ctx.progress`, throw `RevenantError`.
  - **Test:** `src/handlers/spreadsheet/decode.test.ts` — clean SLK/DBF fixtures, CP437 high-byte record, corrupt header/terminator, abort (9 tests).

- [x] **T3 — spreadsheet View + CSV exporter** (REQ-SS-6)
  - `View.tsx`: render grid as HTML table (`toMatrix` exported pure helper).
  - `exporters.ts`: CSV exporter (`text/csv`, RFC 4180 quoting).
  - **Tests:** `src/handlers/spreadsheet/exporters.test.ts` (3); `src/handlers/spreadsheet/View.test.tsx` (1).

- [x] **T4 — close handler-spreadsheet**
  - `index.ts`: assemble `Handler<Grid>`, `register(spreadsheetHandler)`.
  - `canon.ts` + golden digest frozen (`vendors.slk` → `e6c99c35…adc3ae`, independently re-hashed).
  - Conformance test (registry, formats, REQ-3 rules, decode dispatch through handler).
  - Fixtures in `MANIFEST.json`, README format row, `docs/KIRO_LOG.md` entry.
  - Full gate set green: typecheck, lint, test, build, check-headers.
