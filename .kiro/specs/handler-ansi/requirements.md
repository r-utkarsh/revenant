# handler-ansi — Requirements

Source: blueprint §8.4 (ANSI / BBS art handler), §7 (identification signals table),
§10.2 (spec seed), §18.8. Requirements are binding; changes need a spec amendment.

## REQ-AN-1 — SAUCE recognition (EARS: WHEN)

WHEN a probe is analysed and contains a valid SAUCE00 record anchored at
`size − 128` with a sane structure, THE SYSTEM SHALL return a single `ansi`
candidate with confidence **0.9** and human-readable evidence.

**Acceptance criteria**
- The SAUCE magic is the 7-byte string `SAUCE00` (magic `SAUCE` + version `00`)
  located at offset `size − 128` (EOF marker `0x1A` sits immediately before it).
- Structural checks: title (35 B) and author (20 B) and group (20 B) are ASCII and
  non-empty; date is 8 chars (`CCYYMMDD`); `fileSize` (u32le at +90) equals
  `size − 129` (art bytes excluding the EOF marker); `dataType` ∈ {1,5}; `fileType`
  ∈ {1,2} when `dataType == 1`.
- Evidence includes the magic string (`SAUCE`).

## REQ-AN-2 — ANSI without SAUCE (EARS: WHEN)

WHEN a probe contains no SAUCE record but shows ECMA-48 CSI escape-sequence
density and a known ANSI extension (`.ans`, `.asc`, `.diz`, `.nfo`), THE SYSTEM
SHALL return an `ansi` candidate with confidence **0.6** (the extension-only cap)
and evidence.

**Acceptance criteria**
- Confidence 0.6 never exceeds the extension-only cap; it is only awarded when the
  escape density corroborates.
- Evidence includes the CSI signature and the matched extension.

## REQ-AN-3 — Negative (EARS: IF)

IF a probe is empty, one byte, seeded random bytes, or plain text without escape
sequences, THEN THE SYSTEM SHALL return no `ansi` candidate.

## REQ-AN-4 — Decode shape (EARS: WHEN)

WHEN the ansi handler decodes, THE SYSTEM SHALL strip the EOF marker and the
SAUCE record, parse the ECMA-48 subset into a cell-grid payload, and return
`fidelity` plus `losses`.

## REQ-AN-5 — Embalm (EARS: WHEN)

WHEN the identified art is ready for preservation, THE SYSTEM SHALL export the
decoded cell grid through the handler exporters: PNG (well-formed PNG sized to the
grid), Unicode TXT (plain text, no escape sequences, no SAUCE garbage) and SAUCE JSON
(SAUCE record identity fields plus the canonical grid).

**Acceptance criteria**
- PNG bytes start with the PNG signature and contain IHDR/IDAT/IEND with the grid size.
- Unicode TXT lines equal the cell rows; no ESC bytes leak into the text.
- SAUCE JSON parses and carries the canonical grid with the same SHA-256 as the golden digest.
- Exports are deterministic and leak no user ids or scripts.

## Verification map (this spec)

| REQ-AN | Status | Evidence |
|--------|--------|----------|
| REQ-AN-1 | ✅ done (Task 1) | `src/handlers/ansi/sniff.ts` — SAUCE00 at `size − 128` + structure → 0.9; `src/handlers/ansi/sniff.test.ts` |
| REQ-AN-2 | ✅ done (Task 1) | `src/handlers/ansi/sniff.ts` — no SAUCE + CSI density + known ext → 0.6; `src/handlers/ansi/sniff.test.ts` |
| REQ-AN-3 | ✅ done (Task 1) | `src/handlers/ansi/sniff.test.ts` — empty / 1-byte / non-ANSI / plain-text negatives |
| REQ-AN-4 | ✅ done (Task 2) | `src/handlers/ansi/decode.ts` — EOF/SAUCE strip + ECMA-48 subset → cell grid; `src/handlers/ansi/decode.test.ts` |
| REQ-AN-5 | ✅ done (Task 3) | `src/handlers/ansi/exporters.ts` + `src/handlers/ansi/golden.test.ts` (cell-grid JSON SHA-256) |
