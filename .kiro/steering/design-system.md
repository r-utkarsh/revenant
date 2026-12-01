---
inclusion: fileMatch
fileMatchPattern: "src/{ui,state}/**/*"
---
# Crypt design system
- Colours only from CSS variables: --bg #07080A, --surface #0E1116, --bone #E8E2D0, --grave #3A3F4B, --phosphor #7CFFB2, --ember #FF6A3D, --spectral #8B7CFF, --blood #C1121F, plus the text and accent tones in DESIGN.md (--ash, --muted, --ghost, --track, --embalm, --tag-ink, --spectral-soft, --lotus-soft, --lotus-rule, --checker, --lightning). --grave is for lines, never text.
- Fonts are self-hosted: IM Fell English (display), IBM Plex Mono (body), VT323 (terminal). No external font requests.
- DESIGN.md is the visual source of truth: tokens, components, screens and the deliberate departures from the mockups.
- Motion is CSS only, each animation under 1.6 s, never blocks input, honours prefers-reduced-motion.
- Every spooky element carries information (toe tag = file facts, stamp = status). No decoration that hides data.
- Accessibility: keyboard reachable, visible focus, aria-live for status, contrast at least 4.5:1.
