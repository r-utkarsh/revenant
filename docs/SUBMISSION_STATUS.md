# Revenant — Submission Progress & Remaining Tasks

**Project:** Revenant — "Drop a dead file. Watch it walk again." (client-side dead-file resurrection app)
**Repo:** `C:\Users\utkar\Desktop\kiroween` (branch: `spike/ruffle`)
**Today:** Sat 28 Nov 2026
**Hackathon deadline:** 2:00 PM PT on 4 Dec 2026 (~6 days left)
**Kiro credits request deadline:** 12:00 PM PT on 1 Dec 2026 (~3 days left — request now)

> Note: the `AGENTS.md` at `C:\Users\utkar\Desktop\AGENTS.md` describes a different project
> ("Fault Lines", a DevVid Web earthquake puzzle). The actual repo here is **Revenant**, a
> fully client-side Vite + React app that identifies, resurrects and embalms dead file
> formats. All progress below reflects the real code in this repo, not the Fault Lines spec.

---

## 1. Current gate status (verified just now)

| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npm run typecheck` | green (per KIRO_LOG row 25) |
| Lint | `npm run lint` | green |
| Tests | `npm test` | **284 passed / 51 test files — all green** |
| Build | `npm run build` | green |
| Fixtures verify | `npm run fixtures:verify` | green (deterministic manifest) |
| Headers check | `node scripts/check-headers.js` | green |
| Audit (prod deps) | `npm audit --audit-level=high --omit=dev` | green (dev-only findings accepted, documented in docs/SECURITY.md) |

**Last commit:** `0949244 polish(ui): add viewer reset action and fix docs/lint accuracy`
**Untracked (not yet committed):** `public/ruffle/*` (Ruffle SWF player), `spike/` (ruffle spike)

---

## 2. Progress done — every MVP work package is complete

### Core engine (A2 / A3) — tagged `v0-contract`, 2026-11-23
- `src/core/{types,registry,probe,identify,sanitise,hash,report,morgue,morgue-idb}.ts`
- `src/core/{worker-messages,decode-runner,decode.worker,worker-client,sniff-conformance}.ts`
- 121 core tests; contract frozen; `sniff-conformance` confirmed absent from `dist/`

### Dev tooling (D1 / D2)
- `tools/revenant-bytes-mcp/src/index.ts` — read-only MCP (hexdump, find_bytes, read_struct, file_stats) confined to `fixtures/`
- `.kiro/settings/mcp.json`, `.kiro/hooks/{handler-tests,task-gate,fixture-guard,kiro-log}.json`
- 14 self-made fixtures across 5 formats in `fixtures/{ansi,flash,images,spreadsheet,tracker}/`
- `fixtures/MANIFEST.json` with `sha256` + `verifiedBy` (Pillow 12.2.0 for PCX/TGA; libopenmpt via FFmpeg 8.1.1 for MOD)
- `scripts/fixtures/{generate,verify}.ts` + `fixtures:build` / `fixtures:verify` npm scripts (wired into CI)

### UI shell (B1 / B2)
- `src/ui/{DropZone,Autopsy,ToeTag,Morgue,Gallery,ViewerLayout,Reanimate,Onboarding}/`
- `src/App.tsx` stage machine: `onboarding -> drop -> autopsy -> reanimate -> viewer`
- `src/ui/flow/{intake,ViewerStage}.ts(x)` — real file intake (probe + SHA-256 + identify, 64 MB cap, 0.85/0.5 auto-select), worker decode with progress/abort/error, viewer reset + back-to-autopsy

### Handlers — all 5 MVP handlers complete (C1–C5)
| Handler | Formats | Fixtures | Status |
|---------|---------|----------|--------|
| `ansi` (C4) | ANSI/BBS art (.ans/.asc/.diz/.nfo) | `bbs-art.ans`, `dialup-menu.ans` | sniff/decode/View/exports/golden/conformance green |
| `spreadsheet` (C2) | SLK + dBASE III (.slk/.dbf); WK1 deferred (C2b) | `vendors.slk`, `vendors.dbf`, `dos-names.dbf` | sniff/decode/table View/CSV/golden/conformance green |
| `images` (C5) | PCX + TGA (.pcx/.tga); IFF ILBM stretch | 5 image files | sniff/decode (RLE, palettes, TGA origin)/canvas View+zoom/PNG export/golden/conformance green |
| `tracker` (C3) | MOD M.K. (.mod); XM/S3M/IT deferred | `jingle.mod`, `greetings.mod` | sniff/decode/offline WAV render/metadata JSON+WAV export/sample scroller/golden/conformance green |
| `flash` (C1) | SWF (.swf FWS/CWS/ZWS) | `hello-fws.swf`, `hello-cws.swf` | sniff/decode header facts/Ruffle View w/ graceful fallback/original SWF+embed export/golden/conformance green |

### Embalm / preservation report (E1)
- Embalm panel in ViewerStage: per-handler export buttons + `PreservationReport` JSON download with per-export SHA-256s
- `src/core/report.ts` `buildReport` + `downloadReportJson` (sanitises all file-derived strings, revokes blob URLs)

### Docs / compliance
- `README.md` — status table, format table, how to run, how to add a handler
- `docs/ARCHITECTURE.md`, `docs/BLUEPRINT.md`, `docs/KIRO_LOG.md` (25 entries through 2026-11-24), `docs/SECURITY.md`
- `NOTICE.md` (library/font/fixture licences; Ruffle needs an entry now that it's vendored)
- `vercel.json` — CSP + security headers matching docs/SECURITY.md §18.3
- `.env.example`, `.gitleaks.toml`, `.github/workflows/ci.yml` (Node 20 + 24, lint/typecheck/test/fixtures/build/audit/CSP-check/gitleaks)

---

## 3. Remaining tasks to submit (in priority order)

### P0 — Commit everything (do this first)
- [ ] `git add public/ruffle spike/` and commit (Ruffle player is currently untracked; the app can't demonstrate Flash playback without it)
- [ ] Confirm we're on the right branch for submission (`main` vs `spike/ruffle`) — blueprint §13 says commit history should start inside the submission period

### P1 — NOTICE.md completeness (submission checklist item)
- [ ] Add Ruffle (self-hosted, Apache 2.0 / MIT — see `public/ruffle/LICENSE_*` files) and any fonts used in `public/fonts/` to `NOTICE.md`
- [ ] Confirm no `VITE_`-prefixed secrets exist anywhere (`.env.example` uses `NOTE_LLM_API_KEY` only — good)

### P2 — Demo video (S2 — hard requirement, under 3:00, public on YouTube)
- [ ] Record the demo per `docs/BLUEPRINT.md` §15 storyboard (target 2:50):
  1. Intro "dead file" dialog (0:00–0:12)
  2. Home + drop 3 files (0:12–0:25)
  3. Flash playback via Ruffle (0:25–0:50)
  4. Spreadsheet Lotus skin + CSV export (0:50–1:10)
  5. Tracker song + pattern/scroller (1:10–1:35)
  6. ANSI baud-rate drawing + SAUCE toe tag (1:35–1:50)
  7. Embalm preservation report JSON (1:50–2:05)
  8. Kiro story fast-cuts: specs, steering, hooks, MCP hexdump, KIRO_LOG (2:05–2:40)
  9. URL + repo + tagline (2:40–2:52)
- [ ] Upload as public on YouTube, watch end-to-end, confirm < 3:00
- [ ] Add the YouTube URL to `README.md`

### P3 — Deployment check (S1)
- [ ] Deploy to Vercel (static build); verify `public/ruffle/` wasm loads (correct `application/wasm` MIME + CSP `wasm-unsafe-eval`)
- [ ] Test production URL on desktop and a phone in a fresh browser profile
- [ ] Confirm zero runtime network requests during decode (network-off test after first load)

### P4 — Stretch / deferred items (X1 / C2b / tracker secondary formats) — ONLY if time remains after P0–P3 and user approval
- [ ] WK1 spreadsheet support (`handler-spreadsheet` C2b — deferred because record layout unverified)
- [ ] XM / S3M / IT tracker sniff + fixtures
- [ ] Forensic mode (hex, entropy, strings) — stretch
- [ ] IFF ILBM image handler — stretch
- [ ] Optional LLM archaeologist note (`/api/note` proxy) — off by default, requires Vercel env var

### P5 — Final submission package (S1 / M5)
- [ ] `README.md` with architecture diagram, format table, how to run, how to add a handler (mostly done — add video link + deploy URL)
- [ ] Devpost write-up: Inspiration / What it does / How built with Kiro / Challenges / Accomplishments (skeleton in BLUEPRINT §16)
- [ ] Confirm `.kiro/` committed and NOT in `.gitignore` (contest rule)
- [ ] Category: Resurrection

---

## 4. Cut order if behind time (per BLUEPRINT §12)

Never cut: identify engine, Flash, spreadsheet, tracker, ANSI, preservation report, MCP, hooks, steering, specs.

Cut in this order: stretch tier (Forensic, WordStar, IFF) → tombstone PNG → multi-file queue → WAV export → images (keep PCX only).

---

## 5. Immediate next action

**Commit the untracked Ruffle files (`public/ruffle/*` and `spike/`), then run `npm run verify`-equivalent gates one final time (typecheck + lint + test + build + fixtures:verify + check-headers) on `main`.** After that, record the demo video and deploy to Vercel.

---

*Generated by reviewing: KIRO_LOG.md (25 entries), all six spec tasks.md files, BLUEPRINT.md, ARCHITECTURE.md, SECURITY.md, README.md, NOTICE.md, package.json, ci.yml, the full `src/` tree, `fixtures/MANIFEST.json`, and a live `npm test` run (284/284 green).*
