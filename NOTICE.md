# NOTICE

Third-party libraries, fonts and fixtures used in Revenant.

## Libraries

| Name | Version | Licence |
|------|---------|---------|
| React | 18.3.1 | MIT |
| Vite | 7.3.8 | MIT (dev/build only) |
| Tailwind CSS | 3.4.19 | MIT (build only) |
| Zustand | 4.5.7 | MIT |
| Vitest | 4.1.12 | MIT (dev only) |
| typescript-eslint | 8.73.0 | MIT (dev only) |
| eslint-plugin-react | 7.37.5 | MIT (dev only) |
| eslint-plugin-no-unsanitized | 4.1.5 | MPL-2.0 (dev only) |
| tsx | 4.23.15 | MIT (dev only — runs the fixture generator and verifier) |
| zod | 4.6.7 | MIT (Morgue record validation in the app; `/api/note` request schema; MCP server) |
| Ruffle (self-hosted web build in `public/ruffle/`) | 0.8.0 stable, build 2026-11-19 | MIT OR Apache-2.0 (dual; both texts shipped in `public/ruffle/`). SHA-256 of each file in `vendor.lock` |

Add further entries here as libraries are added per handler work packages.
Pre-approved additions: SheetJS (verify licence), libopenmpt wrapper.

## Fonts

Fonts are self-hosted in public/fonts/. Record each font's licence here before use.

| Name | Version | Licence | Use |
|------|---------|---------|-----|
| font8x8 by Daniel Hepper (from IBM's public-domain VGA fonts via Marcel Sondaar) | commit `8e279d2d864e79128e96188a6b9526cfa3fbfef9`, https://github.com/dhepper/font8x8 | Public domain | 8x8 bitmap glyphs for ASCII and the CP437 upper half, embedded in `src/handlers/ansi/font8x8.ts` (source header SHA-256 values listed there). Draws the ANSI view and PNG export. Two glyphs (U+25A0, U+2219) were drawn for Revenant |

## Fixtures

All 14 fixtures are **self-made** by `scripts/fixtures/generate.ts` and covered by the
repository MIT licence. Nothing was downloaded from a third party, so no fixture
attribution is required. Every file is listed in `fixtures/MANIFEST.json` with
`source`, `licence`, `sha256` and `verifiedBy` (`generator-only` or
`independent:<tool>`); see `fixtures/README.md` for the cross-check per format and
what was actually run.

Fixtures that are not self-made must be CC0, public domain, or CC-BY (attributed
below). Anything with an unknown licence does not get added.

### CC-BY fixtures
(none yet)
