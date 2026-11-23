# core-identify — Tasks

Order is binding. Each task names the requirement it satisfies and the test that proves it.
Tick a task only when `npm run typecheck`, `npm run lint` and `npm test` pass.

**Status: complete at tag `v0-contract` (2026-11-23).** 121 core tests pass;
`typecheck`, `lint`, `test` and `build` are green. The `sniff-conformance` module
is absent from `dist/` (verified in task T10).

---

- [x] **T0 — Spec corrections before coding**
  - REQ-1: `FileProbe.name` is the sanitised filename; `tail` is always the last
    min(4096, size) bytes (overlap with `head` is allowed).
  - REQ-9: replace "zod-validated" with the strict hand-written `validateMorgueEntry`
    (no zod in the browser bundle — explicit project decision).
  - Design §4: `done` message carries `sha256`.
  - **Proves:** review; no runtime test.

- [x] **T1 — 4a: identify tie-break** (REQ-2, REQ-5)
  - Sort by confidence descending, then `handlerId` ascending (code-unit order), then
    `formatId` ascending. No other behaviour changes.
  - **Test:** `src/core/identify.test.ts` — ranking, tie-break, auto-select boundaries
    (0.85 / 0.5), empty-list rule, full-list rule, negatives (empty, 1 byte, seeded
    random bytes, PNG renamed `.pcx`).

- [x] **T2 — 4b: sniff conformance helper** (REQ-3)
  - `sniffConformance(handler, formatId, magicBytes)` in `src/core/sniff-conformance.ts`.
    Rule 1: extension + random bytes must score <= 0.6. Rule 2: magic bytes with a wrong
    extension must still identify. Throws a plain `Error`; does not import vitest.
  - **Test:** `src/core/sniff-conformance.test.ts` — compliant stub passes, extension-only
    stub fails rule 1, magic-ignoring stub fails rule 2, unknown formatId throws.

- [x] **T3 — sanitise** (REQ-3, REQ-9; security contract rule 7)
  - `src/core/sanitise.ts`: `sanitiseString`, `sanitiseFilename`. Strip C0/C1 control
    characters and bidi overrides; remove path separators, drive prefixes and leading
    `..`; cap at 256; fall back to `unnamed`; idempotent.
  - Wire `probeFile` to return the sanitised filename.
  - **Test:** `src/core/sanitise.test.ts` — the seven required vectors plus idempotence;
    `src/core/probe.test.ts` — head/tail/size/overlap, slice bounds, sanitised name,
    TOO_LARGE.

- [x] **T4 — worker message validators** (REQ-6, REQ-7)
  - `src/core/worker-messages.ts`: hand-written `validateToWorker`, `validateFromWorker`,
    `validateDecoded`. No zod. Sanitise every string that crosses the boundary.
  - **Test:** `src/core/worker-messages.test.ts` — valid messages, every malformed shape,
    out-of-range fractions, bad error codes, invalid decoded payloads, string caps.

- [x] **T5 — decode worker** (REQ-6, REQ-7, REQ-8)
  - `src/core/decode-runner.ts`: one decode at a time, abort, progress, SHA-256 before
    handler code runs, RevenantError forwarding, unknown errors mapped to `CORRUPT`
    without leaking, sanitised filename, invalid decoded output rejected.
  - `src/core/decode.worker.ts`: thin wiring to the runner.
  - **Test:** `src/core/decode-runner.test.ts` — success, missing handler, busy, abort,
    thrown RevenantError, thrown non-Error, invalid message, invalid decoded output,
    hash-before-decode, sanitised filename, progress 0 and 1, recovery after error.

- [x] **T6 — worker client with watchdog and abort** (REQ-6, REQ-7)
  - `src/core/worker-client.ts`: `createDecodeWorkerClient` plus the `decodeInWorker`
    singleton. 20 s watchdog terminates and recreates the worker; caller abort posts
    `{ type: 'abort' }` with a 1 s hard-terminate fallback; every inbound message is
    validated; busy rejects with `RevenantError('CORRUPT', 'Worker is busy — only one
    decode at a time')`; errors reject with `RevenantError` only.
  - **Test:** `src/core/worker-client.test.ts` — done, progress, busy, watchdog
    terminate/recreate, abort reply, abort grace, malformed message, worker crash,
    transfer list, recovery after restart.

- [x] **T7 — hash correctness** (REQ-8)
  - `sha256Hex` hashes the exact view, not the whole backing buffer (subarray regression).
  - **Test:** `src/core/hash.test.ts` — empty vector, known vector, subarray equals a
    standalone copy, deterministic, does not mutate input.

- [x] **T8 — Morgue** (REQ-9)
  - `src/core/morgue.ts`: `MorgueEntry`, `MorgueStore`, `validateMorgueEntry`,
    `InMemoryMorgue`. `src/core/morgue-idb.ts`: `IndexedDbMorgue` (native IndexedDB, no
    dependency). Metadata only: unknown fields are dropped, names re-sanitised on read.
  - **Test:** `src/core/morgue.test.ts` — valid/invalid records, extra `bytes`/`payload`
    fields dropped, add/list/clear, copies on read, invalid add throws.

- [x] **T9 — preservation report** (REQ-8, REQ-9; E1)
  - `src/core/report.ts`: `buildReport` (sanitises every file-derived string, caps facts,
    evidence, losses and libraries) and `downloadReportJson` (sanitised filename, blob URL
    revoked).
  - **Test:** `src/core/report.test.ts` — contract shape, deterministic timestamp, no
    bytes/payload, sanitised filename and facts, JSON download and revoke.

- [x] **T10 — contract freeze** (all REQs)
  - Re-run typecheck, lint, full test suite, build; confirm `sniff-conformance` is absent
    from `dist/`; append one line to `docs/KIRO_LOG.md`; commit and tag `v0-contract`.
  - **Proves:** the commands above, with output pasted in the task report.
