# core-identify — Requirements

Source: blueprint §10.2 (10 EARS requirements), §6 (contracts), §7 (identification rules),
§18.8 amendment (network exception). These requirements are binding; do not change them
without a contract amendment.

**Status 2026-11-23:** every gap listed below was closed in tasks T1–T9 and the work is
tagged `v0-contract`. The "Draft gap" lines are kept as the record of the original
analysis; the verification matrix at the end reflects the final state.

---

## REQ-1 — Probe on drop (EARS: WHEN)

WHEN a user drops or selects a file, THE SYSTEM SHALL read the first and last 4096 bytes
plus the file size for sniffing, without loading the whole file into memory for that step.

**Acceptance criteria**
- `probeFile(file)` returns a `FileProbe` with `head` (≤ 4096 bytes), `tail` (≤ 4096 bytes),
  `size` (exact), and `name` (sanitised filename — control/bidi characters and path
  separators removed, capped at 256 characters; see REQ-3 and `sanitise.ts`).
- For a file smaller than 4096 bytes, `head` and `tail` each contain the entire file.
- `tail` is always the last `min(4096, size)` bytes. For a file smaller than 8192 bytes it
  overlaps with `head`; the overlap is allowed and expected.
- Only two slices are read: `[0, 4096)` and `[size - 4096, size)`. The full file bytes are
  NOT read during this step.

**Draft gap:** `probe.ts` reads `head` and `tail` correctly. ✅ No gap.

---

## REQ-2 — Identify all handlers (EARS: WHEN)

WHEN a probe is ready, THE SYSTEM SHALL call `sniff` on every registered handler and return
candidates ranked by confidence (descending) with their evidence strings.

**Acceptance criteria**
- `identify(probe)` calls `handler.sniff(probe)` for every handler in the registry.
- The returned `candidates` array is sorted by `confidence` descending.
- Each candidate carries `formatId`, `confidence`, `evidence`, and `handlerId`.

**Draft gap:** `identify.ts` iterates all handlers and sorts. ✅ No gap.

---

## REQ-3 — Extension-only confidence cap (EARS: THE SYSTEM SHALL NOT)

THE SYSTEM SHALL NOT accept a confidence above 0.6 that comes from the extension alone.

**Acceptance criteria**
- Any sniff result with `confidence > 0.6` requires at least one piece of evidence beyond
  the file extension (a byte-level signature or structural check).
- This is enforced by the handler contract (see `handler-contract.md`), not by the core
  identify engine. The core must not suppress or override a handler result, so this
  requirement is satisfied when every registered handler honours the rule.
- A shared conformance helper `sniffConformance(handler, formatId, magicBytes)` lives in
  `src/core/sniff-conformance.ts`. Given a handler and one of its format IDs it:
  1. Builds a probe with a matching extension and random bytes — asserts all results for that
     formatId have `confidence <= 0.6`.
  2. Builds a probe with the caller-supplied `magicBytes` but a mismatched extension —
     asserts the handler still returns a result for that format (signature beats extension).
  Every handler's test suite must call this helper for each of its supported formats.
- The helper itself is tested in `src/core/sniff-conformance.test.ts` with a stub handler
  that correctly obeys the rule (positive) and one that does not (negative — expect throw).

**Draft gap:** No conformance helper exists yet. ❌ Drives task 4b (new sub-task).

---

## REQ-4 — Auto-select (EARS: WHEN)

WHEN the top candidate's confidence is at least 0.85 AND the runner-up's confidence is at
most 0.5 (or there is no runner-up), THE SYSTEM SHALL pre-select that candidate and present
Resurrect as the primary action in the Autopsy UI.

**Acceptance criteria**
- `identify(probe).autoSelected` is set to the top candidate's `handlerId` when
  `top.confidence >= 0.85` and `(runnerUp === undefined || runnerUp.confidence <= 0.5)`.
- `autoSelected` is `null` when these thresholds are not met.

**Draft gap:** `identify.ts` implements this correctly. ✅ No gap.

---

## REQ-5 — Unidentified state (EARS: IF)

IF no candidate reaches a confidence of 0.5 or higher, THEN THE SYSTEM SHALL show an
unidentified state (Forensic view when built).

**Acceptance criteria**
- **Empty list rule:** `identify(probe).candidates` is an empty array when no sniff result
  from any handler reaches `confidence >= 0.5`. `autoSelected` is `null`.
- **Full list rule:** when at least one result reaches `confidence >= 0.5`, `candidates`
  contains **all** results from all handlers (including sub-0.5 ones), sorted by confidence
  descending, with ties broken alphabetically by `handlerId`.
- This allows the Autopsy UI to show low-confidence alternatives for the user to override.
- Tests must verify: empty file, 1-byte file, seeded random bytes, and a PNG renamed `.pcx`
  all return an empty candidates array when no handler's sniff returns `confidence >= 0.5`
  for that input.
- Tests must verify tie-breaking: two handlers with equal confidence are ordered by
  `handlerId` alphabetically.

**Draft gap:** `identify.ts` implements the empty-list and sorting behaviour. ✅ No gap.
Tie-breaking by `handlerId` is not yet in the sort comparator. ❌ Small fix needed (task 4a).

---

## REQ-6 — Progress and cancel during decode (EARS: WHILE)

WHILE a file is decoding, THE SYSTEM SHALL show progress updates to the UI and allow the
user to cancel the operation.

**Acceptance criteria**
- The decode worker posts `{ type: 'progress', fraction, note? }` messages at meaningful
  intervals (at least once at start and once at completion).
- The main thread can post `{ type: 'abort' }` to cancel; the worker aborts the
  `AbortController` and posts `{ type: 'error', code: 'ABORTED', message }`.
- A 20-second watchdog terminates and recreates the worker on timeout.
- `ctx.signal` is passed to `handler.decode()` and honoured.

**Draft gap:** `decode.worker.ts` and `worker-client.ts` are stubs. ❌ **Not implemented.**
Both are listed as work package A3. This requirement drives task 5.

---

## REQ-7 — Error display (EARS: IF)

IF a handler throws `RevenantError`, THEN THE SYSTEM SHALL show a plain-language message
including the error code and leave the UI in a usable state (no stack trace shown).

**Acceptance criteria**
- `RevenantError` is the only error type the worker client forwards to the UI.
- Any other thrown value is wrapped as `RevenantError('CORRUPT', ...)` before forwarding.
- The UI renders the `code` and `message` fields as text; stack traces are never shown.
- After an error the user can drop another file without refreshing.

**Draft gap:** Worker stubs do not forward errors. ❌ **Not implemented.** Drives task 5.

---

## REQ-8 — SHA-256 in worker (EARS: THE SYSTEM SHALL)

THE SYSTEM SHALL compute the SHA-256 of the full file bytes in a worker for the
preservation report.

**Acceptance criteria**
- `sha256Hex(bytes: Uint8Array)` uses `crypto.subtle.digest('SHA-256', ...)` and returns a
  64-character lowercase hex string.
- The hash is computed on the full file bytes, not on the probe.
- The hash is computed inside a Web Worker (or on the main thread only for
  `needsMainThread` handlers), not blocking the UI.
- Known vector: `sha256Hex(new Uint8Array(0))` ===
  `'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'`.

**Draft gap:** `hash.ts` exists and is correct. The worker integration is not yet wired.
✅ `hash.ts` done; ❌ worker wiring pending (task 5).

---

## REQ-9 — Morgue metadata only (EARS: WHEN)

WHEN decoding finishes, THE SYSTEM SHALL store metadata only (filename, size, sha256,
formatId) in the Morgue (IndexedDB), never file bytes.

**Acceptance criteria**
- The Morgue store writes `{ id, name, size, sha256, formatId, timestamp }` only.
- File bytes, decoded payloads, and facts are not persisted. Unknown fields on a record are
  dropped, not stored.
- Records read from IndexedDB are validated with a strict hand-written validator
  (`validateMorgueEntry`) and invalid records are silently dropped. Names are re-sanitised
  on read (defence in depth).
- A Clear button removes all Morgue entries.

**Deviation from §18:** the security contract names zod for IndexedDB validation. zod is
deliberately kept out of the browser bundle: zod 3.x has an open high advisory and zod 4 is
a major bump. The hand-written validator enforces the same per-field constraints (types,
ranges, 64-char lowercase SHA-256, sanitised name, metadata-only allowlist) and is covered
by `src/core/morgue.test.ts`. This deviation is recorded in `docs/SECURITY.md`.

**Draft gap:** `store.ts` is a placeholder. ❌ **Not implemented.** Drives task 8.

---

## REQ-10 — Network restriction (EARS: THE SYSTEM SHALL)

THE SYSTEM SHALL make no network requests at runtime except an optional, consent-gated,
user-initiated POST to the same-origin `/api/note` endpoint.

**Acceptance criteria**
- No `fetch`, `XMLHttpRequest`, `import()`, `new Worker(url)` with remote URL, or WebSocket
  is made outside of the explicit `/api/note` call path.
- The `/api/note` call is behind a visible consent control (UI opt-in), initiated by the
  user, and the app works fully when the proxy is off or returns an error.
- A Playwright network-intercept test (optional, stretch) asserts zero external requests
  during decode of every fixture.
- CSP (`vercel.json`) enforces `connect-src 'self'` to make violations visible in the
  browser console.

**Draft gap:** No network calls are made today (all core stubs). CSP is set in `vercel.json`.
✅ No gap for the current scope; the `/api/note` path is stretch work.

---

## Verification matrix (final state, tag v0-contract)

| REQ | Status | Evidence |
|-----|--------|----------|
| REQ-1 | ✅ done | `probe.ts` (sanitised name via `sanitise.ts`, tail = last `min(4096, size)` bytes, 64 MB cap) — `probe.test.ts` |
| REQ-2 | ✅ done | `identify.ts` calls `sniff()` on every handler and sorts by confidence — `identify.test.ts` |
| REQ-3 | ✅ done | `sniff-conformance.ts` enforces both rules; `sniff-conformance.test.ts` covers the compliant and failing stubs. Handlers must call it per format. |
| REQ-4 | ✅ done | `identify.ts` auto-select at 0.85 / 0.5 — `identify.test.ts` boundary cases |
| REQ-5 | ✅ done | empty-list rule + confidence-descending sort + `handlerId`/`formatId` tie-break — `identify.test.ts` (incl. empty, 1 byte, seeded random, PNG renamed `.pcx`) |
| REQ-6 | ✅ done | `decode-runner.ts` + `decode.worker.ts` + `worker-client.ts` (20 s watchdog, 1 s abort grace) — `decode-runner.test.ts`, `worker-client.test.ts` |
| REQ-7 | ✅ done | only `RevenantError` reaches the UI; unknown throws become `CORRUPT`/`Internal error` — `decode-runner.test.ts`, `worker-messages.test.ts` |
| REQ-8 | ✅ done | `hash.ts` (subarray-safe) computed in the worker before `handler.decode()` — `hash.test.ts`, `decode-runner.test.ts` |
| REQ-9 | ✅ done | `morgue.ts` allowlist validator + `morgue-idb.ts`; metadata only — `morgue.test.ts` |
| REQ-10 | ✅ done | no runtime network calls; CSP `connect-src 'self'` in `vercel.json`, checked by `scripts/check-headers.js`. The `/api/note` proxy remains stretch work. |

Tests: **121 passing** across 11 files (`npx vitest run`), with `typecheck`, `lint`
and `build` green.

## Post-freeze amendment (recorded, not a contract change)

`src/core/types.ts` and the registry are unchanged. Two **new** core modules are
approved for the `needsMainThread` handlers (Flash, tracker):

- `src/core/decode-main.ts` — `decodeOnMainThread(req)`, the same
  signature/error handling as `decodeInWorker`, without a worker.
- `src/core/read-file.ts` — reads the full file bytes for a decode after the
  probe, enforcing the 64 MB cap.

See `design.md` §12 for the rationale and the task list.
