# handler-tracker — Requirements

Source: blueprint §8.3 (tracker handler), §7 (identification signals table),
§11 (golden tests), §19. Requirements are binding; changes need a spec amendment.

## REQ-TR-1 — MOD recognition (EARS: WHEN)

WHEN a probe contains a ProTracker M.K./M!K!/4CHN/6CHN/8CHN/FLT4/FLT8 tag at
offset 1080, or a plausible 15-sample MOD header, THE SYSTEM SHALL return a
`mod` candidate with confidence **0.9** (tagged) or **0.8** (structural) and
human-readable evidence.

**Acceptance criteria**
- Tagged 31-sample MOD: 4-byte ASCII tag at offset 1080 is one of the known set.
- Evidence names the tag, channel count and song title.
- Extension `.mod` alone never exceeds 0.6.

## REQ-TR-2 — Extension-only fallback (EARS: WHEN)

WHEN a probe has a `.mod` extension but no recognised tag/structure, THE SYSTEM
SHALL return a candidate at confidence **0.6**.

## REQ-TR-3 — Negative (EARS: IF)

IF a probe is empty, one byte, seeded random bytes, or plain text without MOD
structure, THEN THE SYSTEM SHALL return no tracker candidate.

## REQ-TR-4 — Decode shape (EARS: WHEN)

WHEN the tracker handler decodes a supported MOD, THE SYSTEM SHALL return facts
(title, channels, pattern count, order count, duration seconds, sample names)
and a structured payload carrying the rendered WAV PCM, honouring `ctx.signal`
and calling `ctx.progress`, never swallowing errors.

**Acceptance criteria**
- Sample names are exposed as facts/metadata (they often hide greetings).
- Duration is computed from the order list and speed/tempo commands.
- Malformed/truncated modules reject with `RevenantError('CORRUPT')`; abort with
  `ABORTED`.

## REQ-TR-5 — Exports (EARS: WHEN)

WHEN the identified module is ready for preservation, THE SYSTEM SHALL export WAV
(`audio/wav`) and metadata JSON (`application/json`, extension `json`).

## Verification map (this spec)

| REQ-TR | Status | Evidence |
|--------|--------|----------|
| REQ-TR-1 | ✅ green | `src/handlers/tracker/sniff.ts` + `sniff.test.ts` |
| REQ-TR-2 | ✅ green | `src/handlers/tracker/sniff.test.ts` |
| REQ-TR-3 | ✅ green | `src/handlers/tracker/sniff.test.ts` negatives |
| REQ-TR-4 | ✅ green | `src/handlers/tracker/decode.ts` + `decode.test.ts` |
| REQ-TR-5 | ✅ green | `src/handlers/tracker/exporters.ts` + `golden.test.ts` |
