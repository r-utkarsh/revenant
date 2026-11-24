# handler-images — Tasks

Order is binding. Each task names the requirement it satisfies and the test that proves it.
Tick a task only when `npm run typecheck`, `npm run lint` and `npm test` pass.

**Status: complete.** Work package C5 of the blueprint (IFF ILBM stays a stretch item).

---

- [x] **T1 — images sniff** (REQ-IM-1, REQ-IM-2, REQ-IM-3, REQ-IM-4)
  - `src/handlers/images/sniff.ts`: `sniff(probe)`, `readPcxHeader`, `readTgaHeader`.
  - PCX 0x0A + version + RLE + sane dimensions → `pcx` at 0.9.
  - TGA structural header + `TRUEVISION-XFILE` footer → `tga` at 0.8; header only + `.tga`
    extension → 0.6; header only without the extension → `[]`.
  - Extension-only `.pcx`/`.tga` → 0.6. Empty / random / plain text → `[]`.
  - **Test:** `src/handlers/images/sniff.test.ts` (9 tests).

- [x] **T2 — images decode** (REQ-IM-5)
  - `decodePcx`: RLE per scanline/plane, 1/2/4/8 bpp, header EGA palette (≤4bpp) and 0x0C
    trailer palette (8bpp), planar RGB for 3+ planes at 8bpp.
  - `decodeTga`: types 1/2/3 raw and 9/10/11 RLE, depths 8/15/16/24/32, embedded colour map,
    origin bit honoured by row flip, BGR(A) → RGBA.
  - Caps before allocation (16384 px side, 64 Mpx); `ctx.progress` per 16 rows / per RLE packet;
    abort per row → `ABORTED`; structural failures → `CORRUPT`.
  - **Test:** `src/handlers/images/decode.test.ts` (14 tests).

- [x] **T3 — images View + PNG exporter** (REQ-IM-6)
  - `png.ts`: `encodeRgbaPng` — 8-bit RGBA, filter 0, stored-deflate zlib, CRC32, multi-block.
  - `exporters.ts`: `pngExporter` (`image/png`, extension `png`).
  - `View.tsx`: pixelated canvas + 1×/2×/4× zoom (`aria-pressed`) + palette strip.
  - **Tests:** `src/handlers/images/exporters.test.ts` (4); `src/handlers/images/View.test.tsx` (2).

- [x] **T4 — close handler-images**
  - `index.ts`: assemble `Handler<ImageRgba>`, `register(imagesHandler)`.
  - Golden digests frozen for all five fixtures (independently re-hashed via OS SHA-256):
    `bones-8bit.pcx` + `bones-raw.tga` share `f82622e5…7cb7f5` (same motif, both 64x48),
    `bones-4bit.pcx` `3f1dbe7a…12a30b`, `bones-rle.tga` `800a839a…7731b7`,
    `bones-paletted.tga` `82aaa426…1a22f4`.
  - Conformance test (registry, formats, REQ-3 rules, decode dispatch through handler).
  - Fixtures already in `MANIFEST.json`, README format row, `docs/KIRO_LOG.md` entry.
  - Full gate set green: typecheck, lint, test, build, check-headers.
