# Fonts

Self-hosted font files (no runtime font requests to other hosts, security contract rule 11).
Each file is pinned by SHA-256 in `vendor.lock` and checked by `scripts/check-vendor.js`; each
font's name, version and licence is recorded in `NOTICE.md`.

- `IBMPlexMono-Regular.ttf`, `IBMPlexMono-SemiBold.ttf`: body and UI text (OFL 1.1).
- `IMFellEnglish-Regular.ttf`: display headings (OFL 1.1).
- `VT323-Regular.ttf`: terminal-style text (OFL 1.1).
