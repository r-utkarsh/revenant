# handler-images — Requirements

Source: blueprint §8.5 (images handler), §7 (identification signals table),
§18.8 (spec seed), §19 (hostile-input caps). Requirements are binding; changes
need a spec amendment.

## REQ-IM-1 — PCX recognition (EARS: WHEN)

WHEN a probe's head begins with the PCX manufacturer byte 0x0A and the header
passes a cheap structural check, THE SYSTEM SHALL return a single `pcx`
candidate with confidence **0.9** and human-readable evidence.

**Acceptance criteria**
- Byte 0 is 0x0A; byte 1 (version) is 0, 2, 3, 4 or 5; byte 2 (encoding) is 1.
- Bits per pixel is 1, 2, 4 or 8; planes is 1..4; dimensions are positive and
  within the 16384 px / 64 Mpx caps.
- Evidence names the dimensions, bits per pixel and plane count.
- Extension `.pcx` alone never exceeds 0.6.

## REQ-IM-2 — TGA recognition (EARS: WHEN)

WHEN a probe carries a TGA header that passes the structural check, THE SYSTEM
SHALL identify it with confidence **0.8** when a `TRUEVISION-XFILE` footer is
present, or **0.6** when only the `.tga` extension plus a sane header are present.

**Acceptance criteria**
- No magic: header fields must validate (colour-map type 0/1, image type 1/2/3/9/10/11,
  depth 8/15/16/24/32, positive dimensions within caps, colour-map length fits).
- Footer detection: `TRUEVISION-XFILE` in the probe tail (the footer sits in the
  last 26 bytes of the file).
- A sane header without footer and without the `.tga` extension returns no candidate.

## REQ-IM-3 — Extension-only fallback (EARS: WHEN)

WHEN a probe has a `.pcx` or `.tga` extension but no signature/structure match,
THE SYSTEM SHALL return a candidate at confidence **0.6** with evidence noting
extension-only.

## REQ-IM-4 — Negative (EARS: IF)

IF a probe is empty, one byte, seeded random bytes, or plain text without PCX/TGA
structure, THEN THE SYSTEM SHALL return no image candidate.

## REQ-IM-5 — Decode shape (EARS: WHEN)

WHEN the images handler decodes, THE SYSTEM SHALL return an RGBA payload
`{ width, height, data }` with `data.length === width * height * 4`, honour
`ctx.signal`, call `ctx.progress`, and never swallow errors.

**Acceptance criteria**
- PCX: RLE decode; 4bpp (header 16-colour palette) and 8bpp (0x0C trailer palette).
- TGA: image types 1, 2, 3 (raw) and 9, 10, 11 (RLE); depths 8, 15, 16, 24, 32;
  colour-mapped images use the embedded colour map; origin bit (0x20) honoured.
- Caps before allocation: 16384 px per side, 64 Mpx total; reject otherwise with
  `RevenantError('CORRUPT')`.
- Truncated RLE runs or missing palettes reject with `CORRUPT`; abort rejects with
  `ABORTED`. Losses are honest (palette alpha, colour-managed tags, other TGA extensions).

## REQ-IM-6 — Embalm (EARS: WHEN)

WHEN the identified image is ready for preservation, THE SYSTEM SHALL export the
RGBA payload as PNG (`image/png`, extension `png`) and the golden test SHALL pin
the SHA-256 of each fixture's RGBA buffer.

## Verification map (this spec)

| REQ-IM | Status | Evidence |
|--------|--------|----------|
| REQ-IM-1 | ✅ green | `src/handlers/images/sniff.ts` + `sniff.test.ts` |
| REQ-IM-2 | ✅ green | `src/handlers/images/sniff.ts` + `sniff.test.ts` |
| REQ-IM-3 | ✅ green | `src/handlers/images/sniff.test.ts` |
| REQ-IM-4 | ✅ green | `src/handlers/images/sniff.test.ts` negatives |
| REQ-IM-5 | ✅ green | `src/handlers/images/decode.ts` + `decode.test.ts` |
| REQ-IM-6 | ✅ green | `src/handlers/images/exporters.ts` + `png.ts` + `golden.test.ts` |
