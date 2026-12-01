# Revenant

> Drop a dead file. Watch it walk again.

A fully client-side web app that identifies files from dead software, resurrects them in the browser, and exports them to modern formats with a preservation report. Files never leave your browser.

## Status

| Work package | State |
|--------------|-------|
| A1 scaffold, CI, steering, hooks | ✅ done |
| A2/A3 core engine (identify, worker, hash, Morgue, report) | ✅ done — tag `v0-contract`, 121 tests |
| D1 `revenant-bytes` MCP | ✅ done |
| D2 fixtures | 🧪 16 self-made fixtures, generator + verifier green |
| B1 crypt UI | ✅ DropZone, Autopsy (real intake facts + format candidates), ToeTag, ViewerLayout, Reanimate (auto-advances), Gallery, Onboarding, Morgue history with Clear (IndexedDB, metadata only); real file → decode → handler View flow wired |
| Archaeologist note | ✅ local note always shown; optional AI note through `/api/note`, off by default, consent-gated, metadata only (see docs/SECURITY.md) |
| B3 flow wiring | ✅ intake (probe/sha/identify, 64 MB cap), candidate pick per §7 preselect rule, worker decode with progress/abort/error + back, viewer renders handler View (ANSI, spreadsheet); worker import path bug fixed |
| C4 ANSI handler (first) | ✅ done — sniff/decode/View/exports/golden/conformance, 141→152 tests green |
| C2 spreadsheet handler | ✅ done — SLK + DBF sniff/decode, table View, CSV export, golden `e6c99c35…`; WK1 deferred (C2b) |
| C5 images handler | ✅ done — PCX/TGA sniff/decode (RLE, palettes, TGA origin), canvas View with zoom, PNG export, five golden RGBA digests, conformance green |
| C3 tracker handler | ✅ done — MOD sniff/decode (M.K.), offline WAV render, metadata JSON + WAV export, sample-name scroller View, golden digests, conformance green |
| C1 flash handler | ✅ done — SWF sniff/decode (FWS/CWS/ZWS header facts, bounded CWS inflate), playback in a sandboxed iframe (opaque origin, network locked off), original SWF + embed export, golden facts, conformance green |
| E1 Embalm panel | ✅ Embalm section in viewer: per-handler export buttons + preservation report (JSON) download with export SHA-256s |

## Formats

| Format | Handler | Fixtures | Status |
|--------|---------|----------|--------|
| Macromedia/Adobe Flash (.swf) | flash | `hello-fws.swf`, `hello-cws.swf`, `corrupt-cws.swf`, `purple-stage.swf` | ✅ implemented — sniff/decode (header facts, bounded CWS body check; a corrupt body never starts the player)/sandboxed Ruffle playback with separate start-failure and playback-failure messages/original SWF + embed export, golden facts, conformance green |
| Lotus 1-2-3 / dBase / SYLK (.wk1, .dbf, .slk) | spreadsheet | `vendors.dbf`, `dos-names.dbf`, `vendors.slk` (WK1 deferred to C2b) | ✅ implemented — sniff/decode (SLK + DBF)/table View/CSV, conformance green |
| Tracker music (.mod, .xm, .s3m, .it) | tracker | `jingle.mod`, `greetings.mod` (XM/S3M/IT deferred) | ✅ implemented — MOD sniff/decode, offline WAV render, sample-name scroller + play/pause View, WAV + metadata JSON export, golden, conformance green |
| ANSI/BBS art (.ans, .asc, .diz, .nfo) | ansi | `bbs-art.ans`, `dialup-menu.ans` | ✅ implemented — sniff/decode/View/exports/golden/conformance green |
| PCX / TGA images (.pcx, .tga) | images | 5 files (8bpp + 4bpp PCX, raw + RLE + paletted TGA) | ✅ implemented — sniff/decode (RLE, palettes, TGA origin)/canvas View with zoom/PNG export/golden digests, conformance green |

## How to run

```bash
npm ci
npm run dev               # http://localhost:5173 (dev server: do not expose it to untrusted networks)
```

Requires Node 20.19+ or 22.12+ (tested on 20.20.2 and 24.16.0). CI runs lint, typecheck, test, `fixtures:verify`, build, `npm audit`, the header and vendor checks and gitleaks on Node 20 and 24.

```bash
npm test                  # unit, golden, fuzz-lite (1,000 mutations per fixture) and security tests
npm run build             # typecheck + production build into dist/
npm run serve:dist        # serve dist/ on 127.0.0.1:8791 with the real vercel.json headers
npm run e2e               # build first; drives the production build in headless Chrome (CHROME_PATH to override)
npm run fixtures:build    # regenerate every fixture + fixtures/MANIFEST.json
npm run fixtures:verify   # hashes, licences, manifest completeness (runs in CI)
```

Optional: enable the pre-commit secret scan once per clone with `git config core.hooksPath .githooks` (needs [gitleaks](https://github.com/gitleaks/gitleaks)).

## Deploy (Vercel)

`vercel.json` sets the build (`npm ci`, `npm run build`, `dist/`) and all security headers. The app needs no environment variables. The optional AI note stays off until you set the variables listed in `.env.example` in the Vercel project settings: `NOTE_ENABLED=true`, a model endpoint and key, and an Upstash Redis store for rate limiting. Also set a spend cap at the model provider. After the first deploy, check the response headers of `/`, `/sandbox/flash.html` and `/ruffle/ruffle.js` against `scripts/check-headers.js`.

## Fixtures

Every fixture is self-made by `scripts/fixtures/generate.ts` — nothing is downloaded,
so hashes are reproducible and licences are unambiguous. `fixtures/MANIFEST.json`
records `verifiedBy` per file (`generator-only` or `independent:<tool>`), and
[fixtures/README.md](fixtures/README.md) documents which independent cross-check to
run per format and what was actually run.

## How to add a handler

1. Create `src/handlers/<id>/` with `index.ts sniff.ts decode.ts View.tsx exporters.ts`.
2. `index.ts` calls `register(handler)` from `src/core/registry`.
3. Add at least two fixtures to `fixtures/<id>/` (write a generator in `scripts/fixtures/writers/`, then `npm run fixtures:build`).
4. Write sniff positive/negative tests (call `sniffConformance()` per format), golden tests per fixture, and a corrupt-file test.
5. Add a row to the table above and an entry to `docs/KIRO_LOG.md`.

See `.kiro/steering/handler-contract.md` for the full contract.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (mermaid data-flow diagram, core module map).

## Licence

MIT — see [LICENSE](LICENSE). Third-party licences: [NOTICE.md](NOTICE.md).
