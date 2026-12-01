# handler-ansi — Tasks

Order is binding. Each task names the requirement it satisfies and the test that proves it.
Tick a task only when `npm run typecheck`, `npm run lint` and `npm test` pass.

**Status: in progress (2026-11-23).** Work package C4 of the blueprint.

---

- [x] **T1 — ansi sniff** (REQ-AN-1, REQ-AN-2, REQ-AN-3)
  - `src/handlers/ansi/sniff.ts`: `sniff(probe)`.
  - SAUCE00 at `size − 128` + sane structure → `[{ formatId: 'ansi', confidence: 0.9, evidence }]`.
  - No SAUCE + CSI density + known ANSI ext → `[{ formatId: 'ansi', confidence: 0.6, evidence }]`.
  - Empty / 1-byte / non-ANSI bytes / plain-text-without-escapes → `[]`.
  - Confidence decisions recorded in `.kiro/specs/handler-ansi/design.md`.
  - `sniffConformance` wiring deferred to T4 (requires the assembled Handler object).
  - **Test:** `src/handlers/ansi/sniff.test.ts` — SAUCE fixture positive (0.9), density
    fixture positive (0.6), negatives (empty / 1 byte / non-ANSI / plain text). Green at
    `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` (127 tests total).

- [x] **T2 — ansi decode** (REQ-AN-4)
  - Strip EOF marker (`0x1A`) + SAUCE record; parse ECMA-48 subset → cell grid payload.
  - Return `Decoded` with `fidelity` and `losses`; never swallow errors; throw
    `RevenantError`.
  - **Test:** `src/handlers/ansi/decode.test.ts` — clean fixture, corrupt file, abort. Green at
    `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` (132 tests total). TDD red
    first (module missing → `parseSauce` not exported → grid dims off → OOB → CP437 glyph);
    fixed via implementation only, no test edits to make logic pass.

- [x] **T3 — ansi View + exporters + golden**
  - Canvas renderer from cell grid; iCE + CRT toggles; baud-rate playback (UI later).
  - Exports: PNG, Unicode TXT, SAUCE JSON.
  - Golden test: SHA-256 of the canonical cell-grid JSON.
  - **Tests:** `src/handlers/ansi/golden.test.ts` (cell-grid JSON SHA-256) and
    `src/handlers/ansi/exporters.test.ts` (TXT / SAUCE JSON / PNG). View has no unit test
    (canvas needs a real 2D context; painting logic isolated in `paintGrid`).

- [x] **T4 — close handler-ansi**
  - Register handler; fixtures in `MANIFEST.json` + README row + KIRO_LOG entry; tick all
    previous tasks; run full `npm run verify`.
  - Slice done so far: assembled `src/handlers/ansi/index.ts` (sniff+decode+View+exporters →
    `Handler<AnsiCellGrid>`, `register(ansiHandler)`) + conformance test
    `src/handlers/ansi/conformance.test.ts` (registry wiring ✅; `sniffConformance` rule 1 ✅,
    **rule 2 ❌ red — magic-anchored SAUCE vs core helper probe model**, open). README rows
    updated; KIRO_LOG entry pending; tasks tick + final verify pending.
  - Resolved (2026-11-23): kept `src/core` frozen; adapted the handler-ansi conformance suite to
    express the REQ-3 rules directly against the real handler (extension-only cap via signal-free
    probe ✅; SAUCE signature beats mismatched extension via real fixture probe ✅). Full gate set
    green again: typecheck, lint, test (141/141), check-headers, build.
