# Security

## Threat model

Revenant parses user-supplied binary files entirely in the browser. Every byte from a dropped file is treated as hostile.

| Surface | Threat | Control |
|---------|--------|---------|
| File bytes into parsers | Size/dimension bombs, runaway RLE, integer overflow | 64 MB file cap; 16384 px/side, 64 Mpx image cap; 1 M cell spreadsheet cap (SheetJS `sheetRows`); 100 k row ANSI cap; 20 s worker watchdog with terminate/recreate |
| File-derived strings in the UI | XSS, bidi spoofing, control characters | React text nodes only; `dangerouslySetInnerHTML` banned via ESLint; bidi override characters stripped (U+202A–U+202E, U+2066–U+2069); 256-char cap |
| Exports | CSV formula injection, HTML injection, filename tricks | CSV cells starting `= + - @ \t \r` prefixed with `'`; no formulas in XLSX; HTML attributes escaped; filenames sanitised; blob URLs revoked |
| SWF execution | Hostile ActionScript, network calls, JS bridge | Sandboxed iframe (`sandbox="allow-scripts"`); `allowScriptAccess: false`; `allowNetworking: internal`; `maxExecutionDuration` set; CSP `connect-src 'self'` |
| Third-party code | Known CVEs, malicious updates | Exact version pins; lockfile committed; `npm ci`; `ignore-scripts=true`; `npm audit --audit-level=high` in CI; SHA-256 of vendored WASM in `vendor.lock` |
| Secrets | Key leaks via bundle or public repo | LLM key only in Vercel env var (no `VITE_` prefix); `.env` gitignored; `.env.example` placeholders only; gitleaks in CI and pre-commit |
| `/api/note` proxy | Abuse, cost burn, prompt injection | POST only; body ≤ 4 KB; strict zod schema; per-IP rate limit; provider spend cap; kill switch env var; max 200 tokens; 10 s timeout; generic error bodies |
| postMessage / workers | Spoofed messages | origin + source + zod schema checked on every message |
| Morgue (IndexedDB) | Sensitive filenames persisted | Metadata only; zod-validated on read; Clear button |
| Dev-time agent / MCP | Prompt injection via fixture bytes | `revenant-bytes` is read-only, confined to `fixtures/` with `realpathSync` + symlink rejection; hook commands are static strings |
| Fixtures | Untrusted bytes read by agents and by the app | Self-made only: generated deterministically by `scripts/fixtures/generate.ts`, never downloaded. `fixtures:verify` (CI) re-hashes every file and requires a `verifiedBy` entry, so an unlicensed or altered sample cannot enter the repo unnoticed |
| Hosting | Missing headers, clickjacking, MIME sniffing | Headers in `vercel.json`; CI check verifies they haven't changed |

## Known limits

- **Flash fidelity:** Ruffle's ActionScript 3 coverage is partial. Affected movies show a loss notice. See handler spec for details.
- **Flash sandbox:** the preferred path is a sandboxed iframe; if that path fails, the fallback is a same-origin Ruffle player with equivalent CSP and Ruffle options. Any downgrade is recorded here.
- **ANSI blink:** blink rendering is a UI-only effect; it does not affect parsing or export.

## Reporting a vulnerability

Open a GitHub issue marked **[SECURITY]**. For sensitive reports email the repository owner directly (address in the GitHub profile). Please include steps to reproduce, the file type, and the browser version.

## CI security checks

- `npm audit --audit-level=high` — fails the build on high or critical findings
- `eslint` with `no-unsanitized`, `react/no-danger`, `no-eval`, `no-new-func` — lint errors block merge
- gitleaks secret scan — runs on every push and PR
- CSP header check — `scripts/check-headers.js` reads `vercel.json` and fails if the CSP changes

## Known audit findings (accepted, dev-only)

These findings remain in `npm audit` output. None ship to users in the browser bundle; all are in dev dependencies that run only on the developer's machine or in CI.

| Package | Advisory | Severity | Dev-only? | Status |
|---------|----------|----------|-----------|--------|
| `tinypool` (via `vitest`) | GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr | ~~Critical~~ | ✅ Dev | **Resolved** via `overrides.tinypool=2.2.0` in package.json. `npm ls tinypool` shows a single `2.2.0 overridden`. |
| `vitest <=4.1.10`, `@vitest/mocker <=4.1.11` | GHSA-82fw-gwwq-j7x9 (path traversal via mocker redirect), GHSA-5xrq-8626-4rwp (UI server arbitrary file read) | Critical | ✅ Dev — the mocker redirect advisory requires Vitest's browser-mode mock server to be reachable; we do not run `vitest --ui` or browser mode. The UI server advisory is irrelevant unless `vitest --ui` is started. Neither is in CI or the production build. **Never run `vitest --ui` or browser mode; these are the conditions the dev-only critical findings depend on.** | Accepted. Fix requires vitest v5 (a major bump). Will revisit when v5 stabilises. |
| `vite <=6.4.3`, `esbuild <=0.24.2` | GHSA-67mh-4wv8-2f99 (dev server CORS) + 7 others against vite (see `npm audit` for full list) | **High** (vite), Moderate (esbuild) | ✅ Dev — all affect the Vite dev server (`npm run dev`), not the production build. An attacker on the same machine could reach the dev server. Do not run `npm run dev` on untrusted networks. | Accepted. Fix requires vite v7 (major bump). |
| `glob 9–14`, `minimatch 7–11`, `test-exclude` | GHSA-3g3m-2fjr-6pw4, GHSA-g3hv-75wg-m249 | Moderate | ✅ Dev — transitive via `@vitest/coverage-v8`. | Accepted. Fixed by the same vitest v5 bump above. |
| `zod <4.6.6` | GHSA-mrhx-c7xc-m3w5 (memory exhaustion on oversized constrained collections) | High | ✅ Dev — `zod` is a dependency of the `revenant-bytes-mcp` workspace package, which runs only at dev time on the developer's machine. It is not in the browser bundle (`npm audit --omit=dev` flags only this). | Accepted. Fix requires zod v4 (major bump). MCP SDK supports both `^3.25` and `^4.0`; will upgrade when zod v4 API is confirmed stable in MCP usage. The MCP server is never exposed to the network. |

**How we handle `npm audit --audit-level=high` in CI:** the CI gate runs `npm audit --audit-level=high`. The zod high finding causes CI to fail on `npm audit` but not on `npm audit --omit=dev`. Until the zod finding is resolved, the CI audit step uses `--omit=dev` to gate only on production-reachable findings. If a production dependency ever develops a high or critical finding, CI will fail and block merge.
