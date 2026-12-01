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

## Amendment 2026-11-30 (REQ-FL-6, REQ-FL-7)

The View section above is superseded by the sandbox in blueprint 18.4 and
docs/SECURITY.md: Ruffle runs only in `/sandbox/flash.html` inside
`<iframe sandbox="allow-scripts">`, and decode runs in the worker
(`needsMainThread` is not set).

- `SwfPayload.bodyStatus: 'ok' | 'corrupt' | 'unverified'`. FWS: `corrupt` when the
  file is shorter than the declared length. CWS: the body is streamed through
  `DecompressionStream('deflate')`, only the first 64 bytes are kept, and output
  is counted up to min(declared length − 8, 128 MiB). A stream error before that
  point means `corrupt`. A clean but short stream is `ok`, with a loss, because
  Ruffle plays what is there. A body over 128 MiB is `unverified`. ZWS is
  `unverified`.
- View states: `corrupt` (from decode; no button, no frame), `idle`, `loading`,
  `playing`, `unavailable` (the frame never became ready, or the blank preload
  failed), `error` (the movie did not load, or Ruffle panicked). The frame is
  removed on `unavailable` and `error`, and a retry button is shown.
- The sandbox reports `playing` after `loadedmetadata` or `readyState === 2`,
  with no `#panic` in the player's shadow root. It reports `error` on a panic or
  after 15 s, and watches for a later panic.
