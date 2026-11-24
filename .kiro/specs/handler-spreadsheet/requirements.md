# handler-spreadsheet — Requirements

Source: blueprint §8.2 (legacy spreadsheet handler), §7 (identification signals table),
§10.2 (spec seed), §18.8. Requirements are binding; changes need a spec amendment.

## REQ-SS-1 — SYLK (SLK) recognition (EARS: WHEN)

WHEN a probe's head begins with the SYLK magic `ID;P` followed by a valid record,
THE SYSTEM SHALL return a single `slk` candidate with confidence **0.8** and
human-readable evidence.

**Acceptance criteria**
- The magic is the 4-byte string `ID;P` at offset 0.
- Evidence includes the magic string and the detected record count.
- Extension `.slk` alone never exceeds 0.6 (extension-only cap).

## REQ-SS-2 — dBASE (DBF) recognition (EARS: WHEN)

WHEN a probe's head begins with a valid dBASE III header byte (0x03) and a sane
record count, THE SYSTEM SHALL return a single `dbf` candidate with confidence **0.8**
and human-readable evidence.

**Acceptance criteria**
- Header byte at offset 0 is 0x03 (dBASE III with memo).
- Evidence includes the version byte and field count.
- Extension `.dbf` alone never exceeds 0.6.

## REQ-SS-3 — Extension-only fallback (EARS: WHEN)

WHEN a probe has a `.slk` or `.dbf` extension but no signature match, THE SYSTEM
SHALL return a candidate at confidence **0.6** with evidence noting extension-only.

## REQ-SS-4 — Negative (EARS: IF)

IF a probe is empty, one byte, seeded random bytes, or plain text without SYLK/dBASE
signatures, THEN THE SYSTEM SHALL return no spreadsheet candidate.

## REQ-SS-5 — Decode shape (EARS: WHEN)

WHEN the spreadsheet handler decodes, THE SYSTEM SHALL parse the SLK grid into
row/column cell payload, return `fidelity` and `losses`, and never swallow errors.

## REQ-SS-6 — Embalm (EARS: WHEN)

WHEN the identified spreadsheet is ready for preservation, THE SYSTEM SHALL export
the decoded grid through the handler exporters: CSV (sheet 1).

## Verification map (this spec)

| REQ-SS | Status | Evidence |
|--------|--------|----------|
| REQ-SS-1 | ⬜ pending | `src/handlers/spreadsheet/sniff.ts` + `src/handlers/spreadsheet/sniff.test.ts` |
| REQ-SS-2 | ⬜ pending | `src/handlers/spreadsheet/sniff.ts` + `src/handlers/spreadsheet/sniff.test.ts` |
| REQ-SS-3 | ⬜ pending | `src/handlers/spreadsheet/sniff.test.ts` |
| REQ-SS-4 | ⬜ pending | `src/handlers/spreadsheet/sniff.test.ts` negatives |
| REQ-SS-5 | ⬜ pending | `src/handlers/spreadsheet/decode.ts` + `src/handlers/spreadsheet/decode.test.ts` |
| REQ-SS-6 | ⬜ pending | `src/handlers/spreadsheet/exporters.ts` + `src/handlers/spreadsheet/exporters.test.ts` |
