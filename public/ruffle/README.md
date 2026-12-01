# Ruffle (vendored)

Ruffle 0.8.0 stable web build (versionName `0.8.0`, buildDate `2026-11-19T21:19:24.863Z`), self-hosted so
the app makes no third-party requests. Licence: MIT OR Apache-2.0; both texts are in this folder.

- SHA-256 of every file is recorded in `/vendor.lock` and checked in CI by `scripts/check-vendor.js`.
- Ruffle is loaded only by the sandboxed `/sandbox/flash.html` frame, never by the app document.
- To upgrade: replace the files, update `vendor.lock`, NOTICE.md and the WASM names if they change,
  then run `npm run build` and `node scripts/e2e-browser.mjs`.
