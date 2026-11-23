# core-identify — Design

Covers: probe, identify engine, worker pipeline, hash, Morgue storage, string sanitisation,
conformance helper. Does not change the §6 contract types.

---

## 1. Module map

```
src/core/
  types.ts              — §6 contract (frozen, no changes)
  registry.ts           — handler registry (done)
  probe.ts              — probeFile() (done)
  identify.ts           — identify() with tie-break fix (small edit)
  hash.ts               — sha256Hex() (done)
  sanitise.ts           — NEW: sanitiseString(), sanitiseFilename()
  sniff-conformance.ts  — NEW: sniffConformance() helper
  worker-messages.ts    — NEW: hand-written message validators (no zod)
  decode-runner.ts      — NEW: testable worker logic (one decode, abort, hash, errors)
  decode.worker.ts      — implement (thin wiring to decode-runner)
  worker-client.ts      — implement (was stub)
  morgue.ts             — NEW: MorgueStore interface + InMemoryMorgue
  morgue-idb.ts         — NEW: IndexedDbMorgue adapter
  report.ts             — implement PreservationReport builder (was stub)
  sniff-conformance.test.ts  — NEW
  sanitise.test.ts           — NEW
  worker-messages.test.ts    — NEW
  morgue.test.ts             — NEW
```

No new npm dependencies. Zod stays out of the browser bundle.

---

## 2. String sanitisation (`sanitise.ts`)

Filenames and any file-derived string must be sanitised before reaching the UI or the Morgue.

```ts
// strips C0/C1 control characters and bidi override codepoints,
// then caps at maxLength (default 256).
export function sanitiseString(raw: string, maxLength = 256): string

// sanitiseString + removes path separators and null bytes,
// collapses runs of dots, never returns empty (falls back to 'unnamed').
export function sanitiseFilename(raw: string): string
```

**Rules (from §18 security contract rule 7):**
- Strip control characters: U+0000–U+001F, U+007F–U+009F.
- Strip bidi override characters: U+202A–U+202E, U+2066–U+2069.
- Cap at 256 characters after stripping.
- `sanitiseFilename` additionally removes `/`, `\`, `:`, NUL (U+0000).
- `sanitiseFilename` collapses leading `..` path traversal segments.
- If the result after all stripping is empty or only whitespace, return `'unnamed'`.

**Idempotence:** `sanitiseFilename(sanitiseFilename(x)) === sanitiseFilename(x)` for all `x`.
This is a required property and is tested explicitly.

**Required test vectors for `sanitise.test.ts`:**

| Input | Expected output | Covers |
|-------|----------------|--------|
| `'hello\u202Eworld.txt'` | `'helloworld.txt'` | bidi override U+202E stripped |
| `'a'.repeat(300) + '.bin'` | 256-char truncated string | length cap |
| `'evil\x00\x01\x1Fname.swf'` | `'evilname.swf'` | control chars stripped |
| `'..\\evil.exe'` | `'evil.exe'` | path separator and traversal removed |
| `'\u202A\u202B\u202C'` | `'unnamed'` | empty-after-strip fallback |
| `'normal.swf'` | `'normal.swf'` | no-op on clean input |
| `sanitiseFilename(sanitiseFilename('..\\evil\u202E.exe'))` === `sanitiseFilename('..\\evil\u202E.exe')` | — | idempotence |

`probeFile` already passes `file.name` unchanged today; after this task it will call
`sanitiseFilename(file.name)` and return the sanitised name in `FileProbe.name`.

---

## 3. Identify — tie-break fix (`identify.ts`)

One-line change to the sort comparator:

```ts
// before
.sort((a, b) => b.confidence - a.confidence)

// after
.sort((a, b) => b.confidence - a.confidence || a.handlerId.localeCompare(b.handlerId))
```

No other changes to `identify.ts`.

---

## 4. Worker message protocol (`worker-messages.ts`)

Hand-written validators — no zod, no browser bundle impact.

### Message shapes (from §6)

**Main → Worker**
```ts
type ToWorkerMsg =
  | { type: 'decode'; handlerId: string; bytes: Uint8Array; filename: string }
  | { type: 'abort' }
```

**Worker → Main**
```ts
type FromWorkerMsg =
  | { type: 'progress'; fraction: number; note?: string }
  | { type: 'done';     decoded: Decoded<unknown>; sha256: string }
  | { type: 'error';    code: RevenantError['code']; message: string }
```

### Validators

```ts
// returns the typed message or throws a plain Error (never RevenantError — this
// is infrastructure, not a user-file error).
export function validateToWorker(msg: unknown): ToWorkerMsg
export function validateFromWorker(msg: unknown): FromWorkerMsg
```

Validation rules:
- `msg` must be a non-null object.
- `msg.type` must be a known string literal.
- For `'decode'`: `handlerId` non-empty string, `bytes` Uint8Array, `filename` string.
- For `'progress'`: `fraction` a finite number in [0, 1].
- For `'done'`: `decoded` a non-null object.
- For `'error'`: `code` one of `'CORRUPT' | 'UNSUPPORTED' | 'TOO_LARGE' | 'ABORTED'`,
  `message` string.
- An unrecognised `type` throws `Error('unknown message type')`.

`postMessage` origin/source checks happen at the call site in `worker-client.ts`, not here.

---

## 5. Decode worker (`decode.worker.ts`)

The worker runs in its own thread. It holds a single `AbortController`; a new one is created
for each decode. Only one decode runs at a time.

**UI contract:** the UI queues file drops and calls `decodeInWorker` only when no decode is
in flight. `decodeInWorker` enforces this as a defensive belt-and-suspenders check: if a
second call arrives while the worker is busy it rejects with
`RevenantError('CORRUPT', 'Worker is busy — only one decode at a time')`. Code `'CORRUPT'`
is used (not `'ABORTED'`) so the UI can distinguish a programming error from a user cancel.
The §6 error code enum is unchanged.

### Lifecycle

```
Main posts { type: 'decode', handlerId, bytes, filename }
  → worker looks up handler in registry
  → handler not found → post { type: 'error', code: 'UNSUPPORTED', … }
  → handler found → new AbortController
      → sha256Hex(bytes) computed first, before handler.decode() runs
      → handler.decode(bytes, ctx) where ctx = { signal, progress, filename }
          progress posts { type: 'progress', fraction, note }
      → resolves → post { type: 'done', decoded, sha256 }
      → rejects with RevenantError → post { type: 'error', code, message }
      → rejects with unknown → post { type: 'error', code: 'CORRUPT', message: 'Internal error' }

Main posts { type: 'abort' }
  → abortController.abort()
  → running decode catches signal, throws RevenantError('ABORTED', …)
  → worker posts { type: 'error', code: 'ABORTED', message }
```

### One decode at a time

The `busy` flag lives in the worker. If a `'decode'` message arrives while `busy` is true
the worker posts `{ type: 'error', code: 'CORRUPT', message: 'Worker is busy' }` and
returns immediately. The client-side `decodeInWorker` also guards with its own `busy` check
and rejects the promise before even sending the message, using the same code and message.

```ts
let busy = false;
// on 'decode' message:
if (busy) {
  self.postMessage({ type: 'error', code: 'CORRUPT', message: 'Worker is busy' });
  return;
}
busy = true;
try { /* decode */ } finally { busy = false; }
```

### Sanitisation

`filename` received in the `'decode'` message is sanitised with `sanitiseFilename` before
being passed to `ctx.filename` and before being stored in the Morgue.

---

## 6. Worker client (`worker-client.ts`)

Runs on the main thread. Owns the `Worker` instance and the watchdog timer.

### API

```ts
export interface DecodeRequest {
  handlerId: string;
  bytes: Uint8Array;        // transferred (not copied) to the worker
  filename: string;
  onProgress(fraction: number, note?: string): void;
  signal: AbortSignal;      // from the caller (UI cancel button)
}

export interface DecodeResult {
  decoded: Decoded<unknown>;
  sha256: string;           // computed by worker before posting 'done'
}

// Returns a promise that resolves with DecodeResult or rejects with RevenantError.
export function decodeInWorker(req: DecodeRequest): Promise<DecodeResult>
```

### Watchdog (20 s, REQ-6)

```ts
const WATCHDOG_MS = 20_000;

// Started when the 'decode' message is sent.
// Cleared when 'done' or 'error' arrives.
// On fire: worker.terminate(); worker = createWorker(); reject with RevenantError('ABORTED', 'Worker timed out')
```

### Message validation

Every `message` event from the worker is passed through `validateFromWorker(e.data)` before
acting on it. An invalid message is treated as `RevenantError('CORRUPT', 'Malformed worker message')`.

### postMessage origin

`Worker` messages do not carry an `origin`; the worker is a same-origin blob URL created by
Vite. The `source` check (`e.source === null` for dedicated workers) is sufficient. The
validator handles structural checks.

### Caller abort

When `req.signal` fires, `decodeInWorker` posts `{ type: 'abort' }` to the worker. If the
worker does not reply within 1 s it is terminated and recreated.

### SHA-256

The worker calls `sha256Hex` on the full `bytes` Uint8Array **before** calling
`handler.decode()`. This guarantees the hash covers the exact original bytes as received,
unmodified by any handler processing. The result is included in the `'done'` message as
`sha256`. This satisfies REQ-8 (hash in worker, full bytes, pre-decode).

---

## 7. Morgue storage — interface + implementations

### Interface (`morgue.ts`)

```ts
export interface MorgueEntry {
  id: string;          // crypto.randomUUID()
  name: string;        // sanitised filename
  size: number;
  sha256: string;
  formatId: string;
  timestamp: number;   // Date.now()
}

export interface MorgueStore {
  add(entry: MorgueEntry): Promise<void>;
  list(): Promise<MorgueEntry[]>;
  clear(): Promise<void>;
}
```

No zod. Each field is validated by a hand-written `validateMorgueEntry(obj: unknown): MorgueEntry`
function in `morgue.ts`:
- `id`: non-empty string.
- `name`: string, re-sanitised on read (defence in depth).
- `size`: finite non-negative integer.
- `sha256`: 64-char lowercase hex string (regex `/^[0-9a-f]{64}$/`).
- `formatId`: non-empty string.
- `timestamp`: finite positive integer.

If validation fails, the record is silently dropped (not shown in the UI, not thrown).

### InMemoryMorgue (`morgue.ts`)

```ts
export class InMemoryMorgue implements MorgueStore {
  private entries: MorgueEntry[] = [];
  async add(entry) { this.entries.push(entry); }
  async list() { return [...this.entries]; }
  async clear() { this.entries = []; }
}
```

Used in tests. No IndexedDB fake needed.

### IndexedDbMorgue (`morgue-idb.ts`)

```ts
export class IndexedDbMorgue implements MorgueStore {
  // Opens 'revenant-morgue' db, store 'entries', keyPath 'id'.
  // add(): idb.put(entry)
  // list(): idb.getAll(), then validates each entry with validateMorgueEntry,
  //         silently drops invalid records.
  // clear(): idb.clear()
}
```

The adapter is a thin wrapper; `openDB` uses native IndexedDB (no library). No zod.
`morgue-idb.ts` is not imported by tests — only `InMemoryMorgue` is used in tests.

### Wiring

The active `MorgueStore` instance is created once in `src/state/store.ts` and passed to
whatever triggers `morgue.add()` after decode completes. The store type is `MorgueStore`
(the interface), not the concrete class, so tests can inject `InMemoryMorgue`.

---

## 8. Sniff conformance helper (`sniff-conformance.ts`)

```ts
/**
 * Checks the two REQ-3 rules for one (handler, formatId) pair.
 * Throws an AssertionError (via vitest expect) if either rule is violated.
 *
 * @param handler    — the handler under test
 * @param formatId   — the specific format to check (must be in handler.formats)
 * @param magicBytes — a Uint8Array that is a valid header for this format
 *                     (used to test signature-beats-extension rule)
 */
export function sniffConformance(
  handler: Handler,
  formatId: string,
  magicBytes: Uint8Array,
): void
```

**Rule 1 — extension-only cap:**
Build a probe: name `'dummy.<ext>'` (first extension for `formatId`), size 64,
`head` = 64 random bytes (from `crypto.getRandomValues`), `tail` = same.
Assert: every result where `result.formatId === formatId` has `confidence <= 0.6`.

**Rule 2 — signature beats extension:**
Build a probe: name `'dummy.zzz'` (unknown extension), size `magicBytes.length`,
`head` = padded to 4096 with zeros, `tail` = same 4096.
Assert: at least one result has `result.formatId === formatId` and `confidence > 0` —
the handler recognised the magic bytes without help from the extension.

This helper is **only called inside test files**. It is not imported by production code.

### Bundle exclusion

`sniff-conformance.ts` must never appear in the production bundle. Two mechanisms ensure this:

1. **`tsconfig.build.json` exclude:** `tsconfig.build.json` already excludes
   `**/*.test.ts` and `**/*.test.tsx`. `sniff-conformance.ts` is not a test file itself, but
   it imports from `vitest` only indirectly — it does **not** import vitest at all. It uses
   only plain `Error` throws and returns `void`; the test file calls `expect()` on the
   results. This means `sniff-conformance.ts` is safe to exist in `src/core/` without
   polluting the bundle, but only if nothing in the production entry graph imports it.

2. **No production import:** `sniff-conformance.ts` is never imported from
   `src/handlers/index.ts`, `src/main.tsx`, or any non-test file. The linter's
   `no-restricted-imports` rule (added in the ESLint config) can enforce this if needed.
   For now, convention + code review is sufficient; the file is clearly named for test use.

**`sniff-conformance.ts` does not import vitest.** It uses only `src/core/types.ts` and
`node:crypto` (for `getRandomValues`). The calling test file imports vitest's `expect` and
calls `sniffConformance` inside a test block; any assertion failure throws vitest's
`AssertionError`, which is what we want.

---

## 9. PreservationReport builder (`report.ts`)

```ts
export interface ReportInput {
  filename: string;        // sanitised
  size: number;
  sha256: string;
  formatId: string;
  confidence: number;
  evidence: string[];
  handlerId: string;
  libraries: { name: string; version: string }[];
  fidelity: Fidelity;
  losses: string[];
  facts: Record<string, string | number>;
  exports: { label: string; mime: string; sha256: string }[];
}

export function buildReport(input: ReportInput): PreservationReport
export function downloadReportJson(report: PreservationReport): void  // creates blob URL, clicks, revokes
```

`buildReport` reads `import.meta.env.VITE_APP_VERSION` (or `'0.1.0'` as fallback) for the
`tool.version` field. This is the only place the version string is injected.

---

## 10. Data flow end-to-end

```
User drops file
  │
  ▼
probeFile(file)                         ← sanitiseFilename on file.name
  │  FileProbe { name, size, head, tail }
  ▼
identify(probe)                         ← calls all handler.sniff(); tie-break sort
  │  IdentifyResult { candidates, autoSelected }
  ▼
Autopsy UI (REQ-4/5)
  │  user confirms (or auto-selects)
  ▼
decodeInWorker(req)                     ← transfers bytes; starts 20s watchdog
  │  worker posts progress → UI
  │  worker posts done { decoded, sha256 }
  │  validateFromWorker on every message
  ▼
DecodeResult { decoded, sha256 }
  │
  ├─► morgue.add({ name, size, sha256, formatId, timestamp })
  │
  ├─► buildReport(...)                  ← downloadReportJson available
  │
  └─► Handler View + Exporters
```

---

## 11. What is NOT in scope for this spec

- Ruffle / Flash sandbox (handler-flash spec)
- SheetJS / tracker / ANSI / image handlers
- Full Autopsy, ToeTag, Reanimate UI components (ui-crypt spec)
- Embalm panel / per-export SHA-256 (export-report spec)
- `/api/note` proxy (stretch)
- Forensic / hex view (stretch)

## 12. Post-freeze amendment: main-thread decode (approved 2026-11-23)

**Why.** §6 says handlers that need the DOM or `AudioContext` (Flash/Ruffle,
tracker/libopenmpt) set `needsMainThread`. The core as frozen only offers
`decodeInWorker`, which always posts to a worker. Shipping those handlers
without a main-thread path would force the app to fake it, so the contract gets
one *additive* module pair. `src/core/types.ts`, `registry.ts` and the worker
protocol are **unchanged** — this is an extension, not a change.

**New modules**

```ts
// src/core/read-file.ts
export async function readFileBytes(file: File): Promise<Uint8Array>;
//  - throws RevenantError('TOO_LARGE') above the 64 MB cap (same constant as probe.ts)
//  - reads the whole file once, after the probe has already run

// src/core/decode-main.ts
export interface MainThreadDecodeRequest {
  handlerId: string;
  bytes: Uint8Array;
  filename: string;
  onProgress(fraction: number, note?: string): void;
  signal: AbortSignal;
}
export async function decodeOnMainThread(req: MainThreadDecodeRequest): Promise<DecodeResult>;
```

**Guarantees (must match `worker-client.ts`)**

- One decode at a time; a second concurrent call rejects with
  `RevenantError('CORRUPT', 'Worker is busy — only one decode at a time')`.
- SHA-256 is computed on the full bytes **before** `handler.decode()` runs, and
  is returned with the decoded payload (`DecodeResult { decoded, sha256 }`).
- Only `RevenantError` escapes. Unknown throws become
  `RevenantError('CORRUPT', 'Internal error')`.
- `ctx.filename` is sanitised; `ctx.signal` is honoured by the handler.
- No worker, no `postMessage`, no transfer list — the caller already holds the
  bytes, which is why the 64 MB cap and the caps in the security contract still
  apply.
- `decode.worker.ts` / `decode-runner.ts` are untouched; this module reuses
  `validateDecoded` so a malformed handler result is rejected identically.

**Why not route these through the worker anyway.** Ruffle needs a DOM element and
tracker playback needs a user-gesture `AudioContext`; both are main-thread APIs.
Hiding that behind a worker round-trip would add latency and break autoplay rules
for no benefit.

**Tests required**

- `decode-main.test.ts`: success, missing handler, concurrent call, caller abort,
  thrown `RevenantError`, thrown non-Error, invalid decoded output, hash-before-
  decode ordering, sanitised filename.
- `read-file.test.ts`: happy path, empty file, 64 MB + 1 rejection, abort ignored
  (reads are short-lived).

**Tasks.** Implemented inside the `handler-flash` and `handler-tracker` specs as
a shared prerequisite (C1/C3), not as a separate work package.

- Ruffle / Flash sandbox (handler-flash spec)
- SheetJS / tracker / ANSI / image handlers
- Full Autopsy, ToeTag, Reanimate UI components (ui-crypt spec)
- Embalm panel / per-export SHA-256 (export-report spec)
- `/api/note` proxy (stretch)
- Forensic / hex view (stretch)
