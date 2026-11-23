# NOTICE

Third-party libraries, fonts and fixtures used in Revenant.

## Libraries

| Name | Version | Licence |
|------|---------|---------|
| React | 18.x | MIT |
| Vite | 5.x | MIT |
| Tailwind CSS | 3.x | MIT |
| Zustand | 4.x | MIT |
| Vitest | 2.x | MIT |
| typescript-eslint | 8.73.0 | MIT (dev only) |
| eslint-plugin-react | 7.37.5 | MIT (dev only) |
| eslint-plugin-no-unsanitized | 4.1.5 | MPL-2.0 (dev only) |
| tsx | 4.23.15 | MIT (dev only — runs the fixture generator and verifier) |

Add further entries here as libraries are added per handler work packages.
Pre-approved additions: @ruffle-rs/ruffle, SheetJS (verify licence), libopenmpt wrapper.

## Fonts

Fonts are self-hosted in public/fonts/. Record each font's licence here before use.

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
