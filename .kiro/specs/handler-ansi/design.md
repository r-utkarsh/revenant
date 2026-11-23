# handler-ansi — Design

Source: blueprint §8.4, §7 (signals), §18.8 amendments.

## Confidence model (decided for this handler)

| Signal | Confidence | Evidence |
|---|---|---|
| SAUCE00 at `size − 128` + structure sane | **0.9** | `SAUCE` magic, title/author/group |
| No SAUCE, CSI escape density + known ANSI ext | **0.6** | `ESC [` sequences, extension |

Rationale: 0.9 satisfies the core pre-select rule (≥ 0.85, runner-up ≤ 0.5 → auto-select).
0.6 is the documented extension-only ceiling; it is only awarded when escape density
corroborates, and is below the 0.85 auto-select bar, so the user confirms in the Autopsy.

## SAUCE layout (v00.5, per `scripts/fixtures/writers/sauce.ts`)

- magic `SAUCE` (5) + version `00` (2) → offset 0
- title (35) → 7; author (20) → 42; group (20) → 62; date (8) → 82
- fileSize u32le (4) → 90; dataType (1) → 94; fileType (1) → 95
- tInfo1–4 u16le (8) → 96; comments (1) → 104; tFlags (1) → 105; tInfoS (22) → 128
- record length fixed at 128; EOF marker `0x1A` immediately precedes the record.

## Structural sanity checks

- title/author/group: ASCII, non-empty after NUL-strip.
- date: exactly 8 digits (`CCYYMMDD`).
- fileSize == `size − 129` (art bytes exclude the EOF marker).
- dataType ∈ {1, 5}; fileType ∈ {1, 2} when dataType == 1.

## CSI escape density

Scan head + tail byte arrays for `ESC [ <params> <final>` sequences (final byte in
0x40–0x7E). Presence of at least one well-formed CSI sequence in head or tail means the
file carries terminal control — corroboration for the extension-based confidence.

## Module map

- `src/handlers/ansi/sniff.ts` — `sniff(probe: FileProbe): SniffResult[]` (Task 1, done).
- `src/handlers/ansi/decode.ts` — decode → cell grid + fidelity/losses (Task 2, done).
- `src/handlers/ansi/canon.ts` — canonical cell-grid JSON + SHA-256 digest (Task 3, done).
- `src/handlers/ansi/View.tsx` — canvas renderer (Task 3, done; iCE + CRT toggles, baud-rate playback deferred to UI work package).
- `src/handlers/ansi/exporters.ts` — PNG / Unicode TXT / SAUCE JSON (Task 3, done).
- `src/handlers/ansi/index.ts` — registers the handler via `core/registry` (Task 4, pending).

## Handler contract compliance

- sniff reads only the probe (head/tail/size/name), never the full file.
- No network, no global state, no imports from other handlers.
- All file-derived strings flow through `src/core/sanitise.ts` before leaving the handler.
