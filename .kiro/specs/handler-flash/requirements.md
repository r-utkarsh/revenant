# handler-flash — Requirements

Source: blueprint §8.1 (Flash handler), §7 (identification signals table),
§11 (golden tests). Requirements are binding; changes need a spec amendment.

## REQ-FL-1 — SWF recognition (EARS: WHEN)

WHEN a probe's head begins with `FWS`, `CWS`, or `ZWS` and the header length
field is plausible, THE SYSTEM SHALL return an `swf` candidate with confidence
**0.9** and human-readable evidence.

**Acceptance criteria**
- Signature at offset 0 is FWS, CWS, or ZWS.
- Byte 3 is the SWF version; bytes 4-7 are the uncompressed file length (LE).
- Evidence names signature, version and declared length.
- Extension `.swf` alone never exceeds 0.6.

## REQ-FL-2 — Extension-only fallback (EARS: WHEN)

WHEN a probe has a `.swf` extension but no valid SWF signature, THE SYSTEM SHALL
return a candidate at confidence **0.6**.

## REQ-FL-3 — Negative (EARS: IF)

IF a probe is empty, one byte, random bytes, or plain text without SWF
structure, THEN THE SYSTEM SHALL return no flash candidate.

## REQ-FL-4 — Decode shape (EARS: WHEN)

WHEN the flash handler decodes, THE SYSTEM SHALL return header facts (signature,
version, uncompressed length, frame count/rate/size when parseable), the original
bytes as payload for the View, honour `ctx.signal`, call `ctx.progress`, and never
swallow errors. CWS (zlib) headers are decompressed enough to read frame facts.

**Acceptance criteria**
- `needsMainThread` is true (Ruffle playback is a DOM concern); decode itself is
  pure and worker-safe.
- Malformed/truncated headers throw `RevenantError('CORRUPT')`.
- Losses are honest: Ruffle AS3 coverage is partial; playback depends on a
  self-hosted Ruffle build.

## REQ-FL-5 — Exports (EARS: WHEN)

WHEN the identified SWF is ready for preservation, THE SYSTEM SHALL export the
original SWF (`application/x-shockwave-flash`, extension `swf`) and an embed
snippet (`text/html`, extension `html`).

## Verification map (this spec)

| REQ-FL | Status | Evidence |
|--------|--------|----------|
| REQ-FL-1 | ✅ green | `src/handlers/flash/sniff.ts` + `sniff.test.ts` |
| REQ-FL-2 | ✅ green | `src/handlers/flash/sniff.test.ts` |
| REQ-FL-3 | ✅ green | `src/handlers/flash/sniff.test.ts` negatives |
| REQ-FL-4 | ✅ green | `src/handlers/flash/decode.ts` + `decode.test.ts` |
| REQ-FL-5 | ✅ green | `src/handlers/flash/exporters.ts` + `golden.test.ts` |
