# core-identify — spec (complete, tagged `v0-contract`)

The first spec, and the contract freeze. It defines what the app does with a file
between "dropped" and "decodable", plus everything every handler depends on.

## What shipped

| Requirement | Module | Tests |
|-------------|--------|-------|
| REQ-1 probe on drop | `src/core/probe.ts`, `sanitise.ts` | `probe.test.ts`, `sanitise.test.ts` |
| REQ-2/4/5 identify | `src/core/identify.ts`, `registry.ts` | `identify.test.ts` |
| REQ-3 confidence rules | `src/core/sniff-conformance.ts` | `sniff-conformance.test.ts` |
| REQ-6/7 decode + cancel + errors | `src/core/decode-runner.ts`, `decode.worker.ts`, `worker-client.ts`, `worker-messages.ts` | `decode-runner.test.ts`, `worker-client.test.ts`, `worker-messages.test.ts` |
| REQ-8 SHA-256 in worker | `src/core/hash.ts` | `hash.test.ts` |
| REQ-9 Morgue (metadata only) | `src/core/morgue.ts`, `morgue-idb.ts` | `morgue.test.ts` |
| E1 preservation report | `src/core/report.ts` | `report.test.ts` |
| Regression sweep | `src/core/smoke.test.ts` | 14 tests |

**121 tests pass** (`npx vitest run`), `typecheck`, `lint` and `build` are green,
and `sniff-conformance` is absent from `dist/` (it is only imported by tests).

## Run it

```bash
npm test                 # whole suite (core today)
npm run test:handlers    # handler tests only (empty until C4 lands)
npm run typecheck
npm run lint
```

## Files

- `requirements.md` — 10 EARS requirements with acceptance criteria and the final verification matrix.
- `design.md` — module map, message protocol, worker lifecycle, sanitisation rules, Morgue schema, report builder, and §12 (post-freeze amendment: main-thread decode).
- `tasks.md` — T0–T10, all ticked.

## Out of scope (next specs)

Handlers (`handler-ansi` → `handler-images` → `handler-spreadsheet` /
`handler-tracker` / `handler-flash`), the crypt UI (`ui-crypt`), the Embalm
panel (`export-report`), and the stretch tier (forensic view, WordStar, IFF ILBM).

Each handler spec must call `sniffConformance()` for every format it claims.
