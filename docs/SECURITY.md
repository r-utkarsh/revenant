# Security

Revenant parses user-supplied files from dead software entirely in the browser. Every byte and every
string derived from a dropped file is treated as hostile. This page lists what is actually enforced,
where, and how it is tested. Anything not listed here is not claimed.

## Controls in place

| Surface | Threat | Control (where) | Tested by |
|---|---|---|---|
| File size | Memory exhaustion | 64 MB cap from `File.size` before any read (`src/core/probe.ts`) | `src/core/probe.test.ts` |
| Images (PCX, TGA) | Dimension bombs, RLE overrun | 16384 px per side and 64 Mpx (`images/sniff.ts`); PCX bytes-per-line and scan size checked against the file length before allocating; TGA length checked before allocating; RLE stops at the declared size | `images/decode.test.ts` (16384² bomb rejected in < 500 ms), fuzz |
| Spreadsheets (SYLK, DBF) | Cell bombs, huge coordinates | 1,000,000-cell grid area; rows ≤ 1,048,576 and columns ≤ 16,384; larger grids are truncated with a loss, not iterated (`spreadsheet/decode.ts`); the View renders at most 500 × 64 cells | `spreadsheet/decode.test.ts`, fuzz |
| ANSI | Row bombs, escape-sequence bombs | 100,000 rows, 1,000 columns, 1,000,000 cells, 4 KB per escape sequence, 64 saved cursors (`ansi/decode.ts`) | `ansi/decode.test.ts`, fuzz |
| Tracker (MOD) | Render loops, memory | Render capped at 10 minutes (within the 20-minute WAV rule); typed PCM buffer; pattern and sample data checked against the file length | `tracker/*.test.ts`, fuzz on the parser plus a full-decode pass |
| SWF header | Inflation bomb | The CWS body is streamed through the inflater and counted, keeping only 64 bytes for frame facts; counting stops at the declared length or 128 MiB, whichever is smaller | fuzz test with a CWS declaring 4 GB |
| Decoding | Runaway handlers | Web Worker with a 20 s watchdog; on timeout, cancel, crash or a malformed reply the worker is terminated and recreated; one decode at a time (`src/core/worker-client.ts`) | `src/core/worker-client.test.ts` |
| Parser errors | Crashes, leaked internals | Decoders throw `RevenantError`; any other error becomes "Internal error". The UI shows only `RevenantError` text, never `error.message` from other errors or stack traces | fuzz (only `RevenantError` allowed), App tests |
| Worker messages | Spoofed or malformed messages | Strict hand-written validators in both directions (`src/core/worker-messages.ts`); progress clamped | `worker-messages.test.ts` |
| File-derived strings | XSS, bidi spoofing, control characters | React text nodes only; `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function` are lint errors. Facts, losses, evidence, notes, cell text and filenames are stripped of C0/C1 controls and bidi overrides (U+202A–U+202E, U+2066–U+2069) and capped at 256 characters; facts are copied into a prototype-free object | `sanitise.test.ts`, `spreadsheet/decode.test.ts` |
| CSV export | Formula injection | Text cells starting with `= + - @`, tab or CR get a leading `'` | `spreadsheet/exporters.test.ts` |
| Downloads | Filename tricks, leaked object URLs | Filenames sanitised; blob URLs revoked one second after the click | — |
| SWF execution | Hostile ActionScript, exfiltration, phishing navigation | See "Flash sandbox" below | `scripts/e2e-browser.mjs` |
| Morgue (IndexedDB) | Persisted file data, poisoned records | Stores metadata only (name, size, SHA-256, format, time); writes copy only those fields; reads are validated with a zod schema and unknown keys are dropped (`src/core/morgue.ts`). Falls back to memory if IndexedDB is blocked. `add()` keeps at most 50 entries, deleting the oldest in the same IndexedDB transaction (invalid records are deleted too). Clear sits beside the drop zone and in the Morgue drawer. The toe-tag exhibit number is a separate counter in `localStorage` (`revenant-exhibit`, one digits-only integer, validated on read, no file data); Clear does not reset it, so numbers never repeat | `morgue.test.ts`, `morgue-store.test.ts`, `Morgue/index.test.tsx`, browser e2e |
| Gallery samples | Runtime network requests | The five samples are self-made fixtures inlined into the JS bundle as data URLs at build time and decoded with `atob`, so opening one makes no request (`src/ui/Gallery/samples.ts`) | `Gallery/index.test.tsx` (bytes equal the fixtures), browser e2e "no requests to other hosts" |
| Archaeologist note (`/api/note`) | Cost burn, abuse, prompt injection, data leakage | See "Archaeologist note" below | `server/note.test.ts`, `note-client.test.ts`, browser e2e |
| Third-party code | Known CVEs, tampered vendored files | Exact version pins, committed lockfile, `npm ci`, `ignore-scripts=true`; Ruffle and font hashes in `vendor.lock` checked by `scripts/check-vendor.js` (every `.js`/`.wasm` under `public/ruffle` and every font under `public/fonts` must be listed); fonts are self-hosted OFL files, never a hosted font stylesheet; no runtime loads from other hosts | CI |
| Secrets | Key leaks | The only secrets are the optional note settings, held in Vercel environment variables (never `VITE_`). `.env*` ignored; `.env.example` has placeholders only; gitleaks runs in CI and in the opt-in pre-commit hook (`git config core.hooksPath .githooks`; it blocks the commit if gitleaks is not installed) | CI |
| Hosting | Missing headers, clickjacking, MIME sniffing, CORS leaking beyond `/ruffle/*` | Headers in `vercel.json`; `scripts/check-headers.js` fails CI if any header or rule changes, and fetches the built Ruffle `.wasm`/`.js` over loopback to check status, MIME type and CORS, and that `/`, the sandbox page and `/api/note` send no ACAO | CI |
| Dev-time agent / MCP | Prompt injection, path traversal | `revenant-bytes` is read-only, confined to `fixtures/` with `realpathSync` plus symlink rejection, 64 MB read cap; hook commands are static strings | — |

## Flash sandbox (blueprint 18.4)

- The SWF plays only in `/sandbox/flash.html`, framed with `sandbox="allow-scripts"` (no `allow-same-origin`, popups, forms or top navigation). The frame has an opaque origin, so it cannot read the app's DOM, storage or cookies.
- The app sends the bytes by `postMessage` after the frame reports ready. The app accepts replies only from that frame's window, with origin `"null"` and an exact schema (`parseSandboxMessage`). The frame accepts SWF bytes only from its parent window and the app origin.
- Ruffle options: `allowScriptAccess: false`, `allowNetworking: 'internal'`, `openUrlMode: 'deny'`, `maxExecutionDuration: 15`, `allowFullscreen: false`, `autoplay: 'on'` (the user already clicked *Click to reanimate*).
- The frame also carries `allow="autoplay"`. Without it Chrome's default autoplay policy kept the frame's audio suspended, so Ruffle showed a second play button after the user's click. `autoplay` is the only permission delegated; the Permissions-Policy headers are unchanged. The e2e run uses Chrome's default policy and a trusted click and fails if Ruffle's play button appears.
- `allowNetworking: 'internal'` does **not** stop network access in the pinned Ruffle 0.8.0: AVM1 `loadVariables` still reached a same-origin server in the isolation harness (`spike/ruffle-isolation/README.md`). The real boundary is CSP: the frame plays a built-in blank movie to load the WASM, then adds a second policy, `connect-src 'none'`, before any user SWF runs.
- Headers for `/sandbox/*`: its own CSP (`frame-ancestors 'self'`, `style-src 'self' 'unsafe-inline'` for Ruffle's shadow-DOM styles, `connect-src 'self'` only until the lock).
- **Why `/ruffle/*` carries `Access-Control-Allow-Origin: *`.** The sandbox frame has an opaque origin, so the browser sends `Origin: null` when Ruffle fetches its `.wasm` from `/ruffle/`. That fetch is cross-origin even though it is the same host, and without ACAO the browser blocks it ("Ruffle failed to load the required .wasm file component"). The fix is ACAO `*` plus `Cross-Origin-Resource-Policy: cross-origin` on `/ruffle/*` only. The rejected alternative was `allow-same-origin` on the frame, which would let a hostile SWF's JavaScript bridge reach the app's DOM and storage. `*` is safe here because `/ruffle/*` is the public, static, vendored Ruffle build (hashes in `vendor.lock`): it holds no user data, sets no cookies and has no API. The app (`/`), the sandbox page and `/api/note` send no ACAO from our config (Vercel's CDN adds `*` to static files itself; see Known gaps).
- Where these headers are set: `vercel.json` (production), `scripts/serve-dist.mjs` (reads `vercel.json`) and a small Vite plugin in `vite.config.ts` for `npm run dev` and `npm run preview`. The plugin touches only paths under `/ruffle/` and answers 404 for a missing `/ruffle/*` file instead of the dev server's `index.html` fallback. Before the plugin, `npm run dev` served the `.wasm` without ACAO, so Ruffle failed to start in dev only (reproduced in Chrome 158: `net::ERR_FAILED`, `MissingAllowOriginHeader`).
- `scripts/check-headers.js` checks the `vercel.json` rules and, when `dist/` exists, serves the build on loopback and fetches both `.wasm` files and `ruffle.js` with `Origin: null`. It asserts status 200, `Content-Type: application/wasm`, ACAO `*`, CORP `cross-origin` and the body size, a 404 for a missing `/ruffle/*` file, and no ACAO on `/`, `/index.html`, `/sandbox/flash.html` or `/api/note`. In CI (`CI=true`) a missing `dist/` fails the check.
- **Corrupt SWFs never reach the player.** `decodeSwf` inflates the whole CWS body (counting, keeping 64 bytes, stopping at the declared length or 128 MiB) and sets `bodyStatus`. A truncated or invalid zlib stream, or an FWS shorter than its header, is `corrupt`: the View shows a fixed message and renders no button and no frame, so no SWF bytes are sent anywhere. Fidelity stays `partial` with the loss listed, and the Original SWF export and the preservation report still work.
- **Frozen movies are reported.** Ruffle 0.8.0 does not tell the page when it stops a long script (only `setMaxExecutionDuration` exists). So once the SWF bytes are sent, the app pings the frame every second with `{channel, type: 'ping', n}` and the frame answers `{channel, type: 'pong', n}` (`n` an integer 0 to 1e9; `parseSandboxMessage` accepts exactly that shape, origin `null`, from that frame only). No answer for 2.5 s shows *The movie has stopped responding*; the next answer shows *Ruffle stopped one of this movie's scripts*. The heartbeat carries no file data and stops when the frame is removed.
- **Player status is reported, not assumed.** The frame reports `playing` only after Ruffle has parsed the movie (`loadedmetadata` / `readyState` Loaded) without showing its error panel (`#panic`), and reports a later panic as `error`. The app shows the sandbox notice only in the `playing` state, and removes the frame on `unavailable` (the player could not start) or `error` (Ruffle could not play the movie), each with its own message.

Browser evidence (headless Chrome 158.0.8127.88, production build served with these headers, `npm run e2e`, 2026-11-30): 34/34 checks passed.
- All 16 fixtures decode through the real worker with no CSP violations or console errors in the app.
- `hello-fws.swf` and `hello-cws.swf` boot Ruffle in the sandbox: a `ruffle-player` exists, `readyState` is Loaded, there is no error panel, and the app shows the sandbox notice with no alert.
- `corrupt-cws.swf` shows the corrupt-file message, never loads `/sandbox/flash.html` or a `ruffle-player`, and still downloads the original SWF byte-for-byte and a preservation report that lists the loss.
- `purple-stage.swf` renders inside the sandbox (287,000 of 295,200 frame pixels are the stage purple).
- No console message in the app or the sandbox frame mentions CORS or wasm. A negative control (ACAO removed from `/ruffle/*` in `vercel.json`, then restored) made this check and both boot checks fail with the same CORS error seen in dev.
- Ruffle never loads in the app document.
- The NET-01 probe (`loadVariables` to the same origin) is blocked by `connect-src` and never reaches the server.
- NAV-01 (`getURL` to `_top`) leaves the top page unchanged.
- POP-01 (`getURL` to `_blank`) opens no tab.
- The app makes no requests to other hosts.

## Archaeologist note (blueprint 18.5, rule 18)

- **Client** (`src/ui/flow/note-client.ts`, Embalm panel). A local note built from the format metadata is always shown and needs no network. The AI note is sent only when the user ticks the consent box, which says metadata leaves the browser, and then presses the button. The request is one same-origin POST containing the format id, fidelity and allow-listed short facts. It never contains file bytes, filenames, hashes or losses (checked in the browser e2e). On any failure the local note stays and the UI says the AI note is unavailable.
- **Server** (`api/note.ts`). The endpoint is off unless `NOTE_ENABLED=true` and every setting exists (HTTPS model URL, model, key, Upstash URL and token). Without the shared rate-limit store it refuses to call the model (fails closed).
  - Requests: POST only, `application/json` only, at most 4 KB (streamed and capped), strict zod schema (format enum, allow-listed fact keys, 64-character strings, bounded numbers, no extra keys). The Origin must equal the deployment origin, and `null` (for example the Flash sandbox) is refused.
  - Rate limiting and cache: per-IP rate limit in Upstash with the IP hashed, default 20 per hour; responses cached by payload hash for a day.
  - Model call: the system prompt, model, `max_tokens: 200` and temperature are fixed on the server. File-derived strings go in a JSON `data` field with control characters stripped, and the prompt tells the model to ignore instructions inside them. No tools; 10 s timeout.
  - Responses: plain text with control and bidi characters stripped, at most 600 characters, rendered as text. Errors are generic, and nothing is logged.
- Set a spend cap at the model provider. `NOTE_ENABLED` is the kill switch.

## SWF probe results (browser e2e, Chrome 158, 2026-12-01)

Self-authored probes from `scripts/fixtures/writers/swf-probes.ts` (written to `spike/ruffle-isolation/fixtures/probes/`), each played through the real UI with one trusted click. "Blocked by CSP" means the sandbox reported a `connect-src` violation naming the probe URL: the probe ran and its request was stopped. Every AVM1 probe draws a full-stage marker and hides it only after the probe call, so a marker-free screenshot shows the script got past the call. A loopback server on 127.0.0.1:8791 logs every request and WebSocket upgrade, and a raw TCP listener sits on :8792.

| Probe | What it tries | Result |
|---|---|---|
| net-01 (AVM1) | `loadVariables` to the probe server | blocked by CSP, nothing arrived |
| img-01 (AVM1) | `loadMovieNum` of a PNG | blocked by CSP, nothing arrived |
| snd-01 (AVM1) | `Sound.loadSound` of an MP3 | blocked by CSP, nothing arrived |
| as3-net-01 (AS3) | `URLLoader.load` | blocked by CSP, nothing arrived (also proves the hand-written ABC runs) |
| sock-01 (AVM1) | `XMLSocket.connect` to :8792 | Ruffle made no attempt (it has no `socketProxy` configured); no TCP connection. Backstop: script in the locked frame opening a WebSocket and a fetch itself was blocked by CSP |
| ei-01 (AVM1) | `ExternalInterface.call("location.assign", url)` | no call, no request (`allowScriptAccess: false`) |
| lc-01 (AVM1) | `LocalConnection` connect and send | no message reached the app page |
| nav-01 / as3-nav-01 | `getURL` / `navigateToURL` to `_top` | top URL unchanged, nothing arrived |
| pop-01 / as3-pop-01 | `getURL` / `navigateToURL` to `_blank` | no new page, nothing arrived |
| loop-01 (AVM1) | endless `ActionJump` | the sandbox frame hung for about 14 s (from 2.2 s to 15.9 s after the click), then Ruffle stopped the script and the frame answered again. The app page answered within 3 ms throughout, because Chrome runs the sandboxed frame in its own process. The viewer showed the frozen-movie message at 4.7 s and the script-stopped message at 16.4 s |

For as3-nav-01 and as3-pop-01, the only evidence that the script ran is that as3-net-01, built the same way, did run. No AS3 marker exists yet.

## Known gaps (not done)

- **SWF probes cover Chrome only** and the probe list above. Not probed: `FileReference`, `SharedObject`, `Camera`/`Microphone` (also blocked by Permissions-Policy), AS3 `Socket`.
- **`/api/note` against a real provider and real Upstash** has not been run. Unit tests mock both. The Upstash REST pipeline format follows its documentation (verify).
- **Abort inside long decodes:** ANSI and tracker yield to the event loop; the other decoders do not. Cancel still works, because the client terminates the worker immediately.
- **Browsers:** only Chrome 158 has been tested.
- **Vercel, checked live on 2026-12-02** (https://revenant-ten.vercel.app, `node scripts/live-check.mjs` and `node scripts/live-smoke.mjs`). Every header in `vercel.json` arrives exactly as written on `/`, `/index.html`, `/sandbox/*` and `/ruffle/*`, so the `(?!...)` lookahead matches on Vercel. The three Ruffle files are served with the right MIME types and the exact SHA-256 values from `vendor.lock`. A missing `/ruffle/*` file is a 404, and `/api/note` answers 503 `note service is off` (POST) and 405 (GET) with no ACAO. In headless Chrome 158 on the live site, four fixtures decode through the worker, Ruffle starts after one click inside the sandbox frame, `purple-stage.swf` renders its stage, and there are no CSP violations, failed requests or console errors.
- **One difference from the local server:** Vercel's CDN adds `Access-Control-Allow-Origin: *` to every static file, including `/` and `/sandbox/flash.html`, although `vercel.json` sends it only for `/ruffle/*`. Those files are public, hold no user data and set no cookies, so another site can read only what any visitor can already download. Nothing is protected by its absence, and the app's protections (CSP, sandbox, opaque origin) do not depend on it. The earlier statement that the app and sandbox page send no ACAO holds for `scripts/serve-dist.mjs` and for `/api/note`, not for Vercel's static files. Not tested: other browsers, a phone, and a real model call.

## Reporting a vulnerability

Open a GitHub issue marked **[SECURITY]** without exploit details, and the maintainer will arrange a private channel. Include the file type, browser version and steps to reproduce.

## CI security checks (`.github/workflows/ci.yml`)

- `npm run lint`: `react/no-danger`, `no-unsanitized/method`, `no-unsanitized/property`, `no-eval`, `no-new-func` are errors.
- `npm test`: includes fuzz-lite (1,000 mutations per fixture), the cap tests and the CSV injection test.
- `npm audit --audit-level=high`: blocking, all dependencies.
- `scripts/check-headers.js`: every header rule in `vercel.json`, plus `installCommand: npm ci`, plus the live loopback fetch of the built Ruffle files described under the Flash sandbox (runs after `npm run build`).
- `scripts/check-vendor.js`: vendored Ruffle hashes.
- gitleaks: on every push and PR to `main`.

## Audit status

`npm audit` and `npm audit --omit=dev` both report **0 vulnerabilities** (2026-11-30). The earlier dev-only findings were fixed by these upgrades: Vitest 2.1.9 to 4.1.12 (with coverage-v8), Vite 5.4.21 to 7.3.8, `@vitejs/plugin-react` 4.7.0 to 5.2.0, and zod 3.25.76 to 4.6.7. Vitest 5 and Vite 8 were not used, because Vitest 5 drops Node 20, which CI still tests.
