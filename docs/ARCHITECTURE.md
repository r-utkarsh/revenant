# Architecture

## Data flow

```mermaid
flowchart LR
  U[User drops file] --> P[Probe: head 4KB, tail 4KB, size, name]
  P --> ID[Identify engine]
  subgraph REG[Handler registry]
    H1[flash]
    H2[spreadsheet]
    H3[tracker]
    H4[ansi]
    H5[images]
  end
  ID -- sniff all --> REG
  REG -- ranked candidates --> AU[Autopsy UI]
  AU -- confirm --> W[Decode worker]
  W -- Decoded payload --> V[Handler View]
  V --> EX[Exporters]
  V --> PR[Preservation report]
  PR --> DB[(IndexedDB morgue - metadata only)]
  EX --> OUT[Download: PNG, CSV, XLSX, WAV, HTML]
  subgraph DEV[Dev-time only]
    K[Kiro: specs, steering, hooks] <--> MCP[revenant-bytes MCP]
    MCP --> FX[fixtures]
  end
```

## Key decisions

- **Static SPA, no backend:** judges need no keys or logins, files stay private, deploy is free and reliable.
- **Handlers describe themselves** via `sniff()` + format metadata; adding a format means adding one folder, and handlers auto-register through `import.meta.glob`.
- **Two-stage decode/view:** decode is pure, testable and worker-safe; `View` is React.
- **Main-thread concerns:** Flash playback never runs in the app document. The Flash View creates an `<iframe sandbox="allow-scripts">` for `/sandbox/flash.html`, sends the SWF bytes by `postMessage`, and the frame runs self-hosted Ruffle with `connect-src 'none'` locked in before the movie starts (see docs/SECURITY.md). Tracker playback uses Web Audio in the View. All decodes run in the worker behind the validated message bridge; no handler sets `needsMainThread`.
- **Metadata-only persistence:** the Morgue stores names, hashes and formats, never file bytes.
- **No runtime network:** fonts, WASM and Ruffle are self-hosted; CSP keeps `connect-src 'self'`.

## Core modules (`src/core`, frozen at `v0-contract`)

| Module | Responsibility |
|--------|----------------|
| `types.ts` | The §6 contract. Never edited inside a handler task. |
| `registry.ts` | `register` / `getHandler` / `getAllHandlers`, duplicate-id guard. |
| `probe.ts` | Head/tail 4 KB + size, 64 MB cap, sanitised filename. |
| `identify.ts` | Runs every `sniff`, ranks by confidence then `handlerId`/`formatId`, applies the 0.85 / 0.5 auto-select rule. |
| `sanitise.ts` | Strips control + bidi characters, caps at 256, safe filenames. |
| `sniff-conformance.ts` | Test-only helper enforcing the extension-cap and signature-beats-extension rules. |
| `worker-messages.ts` | Hand-written validators for both directions of the worker protocol. |
| `decode-runner.ts` | Worker-side logic: one decode at a time, abort, hash-before-decode, error mapping. |
| `decode.worker.ts` | Thin wiring to the runner. |
| `worker-client.ts` | Main-thread client: 20 s watchdog, message validation; on cancel, timeout, crash or a malformed reply the worker is terminated and recreated. |
| `hash.ts` | `sha256Hex` via `crypto.subtle`. |
| `morgue.ts` / `morgue-idb.ts` | Metadata-only store, allowlist validator, IndexedDB adapter. |
| `report.ts` | `buildReport` + `downloadReportJson`. |

## Dev-time tooling

- `tools/revenant-bytes-mcp` — read-only MCP server (hexdump, find_bytes, read_struct, file_stats) confined to `fixtures/` with `realpath` checks, so agents inspect real bytes instead of guessing offsets.
- `scripts/fixtures/` — deterministic fixture generator (`fixtures:build`) and manifest verifier (`fixtures:verify`, runs in CI). See `fixtures/README.md`.
- `.kiro/hooks/` — tests on save, green-before-task gate, fixture licence guard, automatic `docs/KIRO_LOG.md` entry.
