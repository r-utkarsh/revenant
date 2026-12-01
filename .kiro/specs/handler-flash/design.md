# handler-flash — Design

## Overview

The Flash handler identifies SWF files (FWS/CWS/ZWS), extracts header facts, and
plays them through a self-hosted Ruffle player when available. Decode is pure and
worker-safe; View is main-thread and uses Ruffle from `/ruffle/` if present.

## Sniffing

- Bytes 0-2 in {FWS,CWS,ZWS}, version byte present, declared uncompressed length
  >= 8 and plausible (>= file size for FWS, > 0 for compressed) → 0.9.
- Extension-only `.swf` without valid signature → 0.6.
- Empty / random / plain text → `[]`.

## Decode

Payload `SwfPayload`:

```ts
interface SwfPayload {
  bytes: Uint8Array;     // original file bytes
  signature: 'FWS' | 'CWS' | 'ZWS';
  version: number;
  uncompressedLength: number;
  frameSize?: { xMin: number; xMax: number; yMin: number; yMax: number };
  frameRate?: number;
  frameCount?: number;
}
```

- Parse header (8 bytes). For CWS, inflate zlib payload to read the RECT, frame
  rate and frame count. ZWS (LZMA) is recognised but frame facts may be
  unavailable; loss recorded honestly.
- Bounds-check every read; cap decompression output to the declared length.
- `ctx.progress` at start/end; abort checked.

## View

- If `window.RufflePlayer` exists (or `/ruffle/ruffle.js` can be loaded), create
  a player, load the SWF from a Blob URL, and render with click-to-play.
- If Ruffle is unavailable, show a clear fallback message with header facts and
  an explanation. No silent failure.

## Exporters

- Original SWF: `application/x-shockwave-flash`, extension `swf`.
- Embed snippet: `text/html`, extension `html`, a small self-contained wrapper
  referencing `/ruffle/ruffle.js`.

## Security

- No `innerHTML` with file-derived content; facts are rendered as text.
- Blob URL is revoked on unmount.
- Ruffle script is loaded only from same-origin `/ruffle/ruffle.js`.
