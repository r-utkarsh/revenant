# handler-tracker — Tasks

Order is binding. Tick a task only when typecheck, lint and tests pass.

**Status: complete.** Work package C3 of the blueprint (MOD M.K. family; XM/S3M/IT deferred).

---

- [x] **T1 — tracker sniff** (REQ-TR-1, REQ-TR-2, REQ-TR-3)
  - `sniff.ts`: MOD tag at offset 1080 (M.K./M!K!/4CHN/6CHN/8CHN/FLT4/FLT8) → 0.9 with tag/channels/title evidence.
  - Extension-only `.mod` → 0.6. Empty/random/plain text without structure → `[]`.
  - **Test:** `sniff.test.ts` (4 tests).

- [x] **T2 — tracker decode (MOD + WAV render)** (REQ-TR-4)
  - Parse title, 31 sample headers, song length, 128 orders, patterns, sample data.
  - Offline render to 16-bit mono WAV at 22050 Hz: basic ProTracker mixer with speed/tempo, position jump, pattern break, volume, volume slide, tone portamento.
  - Caps: 10 min render; bounds-checked offsets; abort between rows; `CORRUPT` on truncation.
  - **Test:** `decode.test.ts` (5 tests).

- [x] **T3 — View + exporters** (REQ-TR-5)
  - `View.tsx`: metadata, sample-name scroller, play/pause via Web Audio from decoded WAV.
  - `exporters.ts`: WAV (`audio/wav`) and metadata JSON (`application/json`, deterministic).
  - **Tests:** `View.test.tsx` (1), `exporters.test.ts` (2).

- [x] **T4 — close handler-tracker**
  - `index.ts`: assemble `Handler<TrackerModule>`, register.
  - Golden metadata JSON digests frozen (independent OS SHA-256 cross-check): jingle.mod `ac232212…6f2d`, greetings.mod `50af9d2a…6493`.
  - Conformance (registry, REQ-3 rules, decode dispatch, View+exporters). Full gates green.
