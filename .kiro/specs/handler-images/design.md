# handler-images — Design

## Overview

The images handler identifies and decodes PCX and TGA raster images into a plain
RGBA payload, renders them pixelated on a canvas, and exports PNG. IFF ILBM is a
stretch item and out of scope for this spec.

## Sniffing

- PCX: manufacturer 0x0A + version in {0,2,3,4,5} + encoding 1 + bpp in {1,2,4,8}
  + planes 1..4 + sane dimensions → confidence 0.9 (signature + structure).
- TGA: no magic. Structural check over the 18-byte header:
  colour-map type 0/1, image type 1/2/3/9/10/11, depth 8/15/16/24/32, positive
  dimensions within caps, colour-map length consistent with type.
  - plus `TRUEVISION-XFILE` in the probe tail → 0.8.
  - sane header only (no footer): candidate at 0.6 if the extension is `.tga`,
    otherwise no candidate (avoids false positives).
- Extension-only `.pcx`/`.tga` (no structure) → 0.6, never above.
- Empty / 1-byte / random / plain text → `[]`.

## Decode

Payload `ImageRgba`:

```ts
interface ImageRgba {
  width: number;
  height: number;
  data: Uint8Array; // RGBA, row-major, top-left origin
}
```

- PCX: parse the 128-byte header, RLE-decode per scanline across planes, expand
  bits per pixel (1/2/4/8), map through the 16-colour header palette (4bpp) or the
  256-colour 0x0C trailer palette (8bpp). Reject truncated runs and missing palettes.
- TGA: parse the 18-byte header + ID field, optional colour map, then raw or RLE
  packets. Support types 1/2/3 and 9/10/11, depths 8/15/16/24/32; BGR(A) → RGBA;
  honour the origin bit by flipping rows. 16-bit pixels expand 5-5-5 through the
  `(v << 3) | (v >> 2)` rule.
- Caps: 16384 px per side, 64 Mpx total, checked before allocation. RLE stops at
  the declared pixel count (extra bytes ignored, missing bytes reject).
- `ctx.progress` per 16 scanlines; abort checked per scanline. `CORRUPT` for any
  structural failure, `ABORTED` for abort. Losses list what the RGBA view cannot
  carry (e.g. palette alpha, TGA developer area/extensions).

## View

- React canvas: `createImageData` + `putImageData`, `image-rendering: pixelated`,
  scaled to the container; a palette strip for paletted inputs comes from decoded
  facts (first N colours). No user HTML.

## Exporters

- PNG: hand-rolled RGBA PNG writer (8-bit RGBA, stored-deflate zlib, CRC32) in
  `png.ts`; exporter `id: 'png'`, label `PNG image`, `image/png`, extension `png`.
- Golden test: SHA-256 over the raw RGBA buffer (`gridSha256Hex` equivalent) for
  every fixture.

## Module files

- `src/handlers/images/sniff.ts` — `sniff(probe): SniffResult[]`.
- `src/handlers/images/decode.ts` — `decodePcx`, `decodeTga`, `decodeImage`.
- `src/handlers/images/png.ts` — `encodeRgbaPng`.
- `src/handlers/images/exporters.ts` — `pngExporter`, `imageExporters`.
- `src/handlers/images/View.tsx` — canvas renderer.
- `src/handlers/images/index.ts` — assembles `Handler<ImageRgba>` + `register`.
- Tests: `sniff.test.ts`, `decode.test.ts`, `exporters.test.ts`, `golden.test.ts`,
  `conformance.test.ts`.
