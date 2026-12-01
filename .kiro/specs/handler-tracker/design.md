# handler-tracker — Design

## Overview

The tracker handler identifies and decodes ProTracker MOD modules (M.K. family).
It extracts metadata (title, channels, patterns, duration, sample/instrument
names) and renders an offline PCM WAV for export and playback. XM/S3M/IT are
deferred (the blueprint lists them in §7 signals but MVP fixtures are MOD only).

## Sniffing

- Tagged 31-sample MOD: 4-byte ASCII tag at offset 1080 in
  {M.K., M!K!, 4CHN, 6CHN, 8CHN, FLT4, FLT8,FLT4?} / known tags → 0.9, evidence
  includes tag, channels, title.
- Structural fallback (no tag, 15-sample style): if plausible sample headers and
  song length exist → 0.8 (conservative); otherwise extension-only `.mod` → 0.6.
- Empty / random / plain text without structure → `[]`.

## Decode

Payload `TrackerModule`:

```ts
interface TrackerModule {
  title: string;
  channels: number;
  patternCount: number;
  orderCount: number;
  durationSeconds: number;
  samples: { name: string; length: number }[];
  wav: Uint8Array; // RIFF/WAVE PCM 16-bit mono
}
```

- Parse 20-byte title, 31 sample headers, song length, restart, 128 orders, tag.
- Pattern count = max(orders[0..songLength)) + 1.
- Render offline: basic ProTracker period table + Amiga-style mixing at ~22.05kHz
  mono 16-bit. Supports set-speed (Fxx < 0x20), set-tempo (Fxx >= 0x20),
  position jump (Bxx), pattern break (Dxx), set volume (Cxx), volume slide (Axx),
  tone portamento (3xx), and sample trigger. This covers the simple fixtures;
  unhandled effects are reported as losses only when they materially affect output.
- Caps: reject modules whose computed sample/pattern extents exceed the file.
- `ctx.progress` during render; abort checked between rows.

## View

- Metadata panel (title, channels, patterns, duration).
- Sample-name scroller (names are often the interesting artefact).
- Static pattern/row summary (not a full tracker editor).
- Play/pause/seek via Web Audio `AudioBufferSourceNode` fed from decoded WAV.

## Exporters

- WAV: `audio/wav`, extension `wav`, the rendered PCM.
- Metadata JSON: `application/json`, extension `json`, deterministic.

## Module files

- `sniff.ts`, `decode.ts`, `render.ts` (MOD->PCM), `wav.ts`, `exporters.ts`,
  `View.tsx`, `index.ts`, plus tests and golden.
