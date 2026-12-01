# handler-flash — Tasks

Order is binding. Tick a task only when typecheck, lint and tests pass.

**Status: complete (handler core).** Work package C1 of the blueprint. Playback requires a
self-hosted Ruffle build at `/ruffle/ruffle.js`; the View degrades gracefully when absent.

---

- [x] **T1 — flash sniff** (REQ-FL-1, REQ-FL-2, REQ-FL-3)
  - `sniff.ts`: FWS/CWS/ZWS + plausible length/version → 0.9 with evidence.
  - Extension-only `.swf` → 0.6. Empty/random/plain text → `[]`.
  - **Test:** `sniff.test.ts` (4 tests).

- [x] **T2 — flash decode** (REQ-FL-4)
  - Parse 8-byte header; for CWS inflate zlib to read RECT/frame rate/count.
  - ZWS recognised but frame facts deferred with honest loss. `needsMainThread: true` on handler.
  - Abort checked; malformed headers throw `CORRUPT`.
  - **Test:** `decode.test.ts` (4 tests).

- [x] **T3 — View + exporters** (REQ-FL-5)
  - `View.tsx`: click-to-reanimate via same-origin `/ruffle/ruffle.js`; clear fallback when unavailable; Blob URL revoked on unmount.
  - `exporters.ts`: original SWF (`application/x-shockwave-flash`) and embed HTML (`text/html`, no external hosts).
  - **Tests:** `View.test.tsx` (1), `exporters.test.ts` (2).

- [x] **T4 — close handler-flash**
  - `index.ts`: assemble `Handler<SwfPayload>`, register, `needsMainThread: true`.
  - Golden header-facts digests frozen (independent OS SHA-256 cross-check): hello-fws.swf `3d81b02c…daa4`, hello-cws.swf `cffb5191…9fbc`.
  - Conformance (registry, REQ-3 rules, decode dispatch, View+exporters). Full gates green.

- [x] **T5 — corrupt body and player status** (REQ-FL-6, REQ-FL-7; amendment 2026-11-30)
  - `decode.ts`: inflate the whole CWS body to check it (bounded, 64 bytes kept) and set `payload.bodyStatus`; the sandbox line is no longer listed as a loss.
  - `View.tsx`: corrupt state with no button or frame; separate `unavailable` / `error` / `playing` messages; sandbox notice only when playing; a failed frame is removed.
  - `public/sandbox/flash.js`: reports `playing` only after Ruffle's `loadedmetadata` / `readyState` Loaded with no `#panic`.
  - Fixtures `corrupt-cws.swf` and `purple-stage.swf` (writer `scripts/fixtures/writers/swf.ts`), golden digests added; fuzz targets extended.
  - **Tests:** `decode.test.ts` (+4), `View.test.tsx` (+4), `sniff.test.ts`, `golden.test.ts` (+2), e2e (`npm run e2e`).
