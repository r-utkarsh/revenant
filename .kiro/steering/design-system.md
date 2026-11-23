---
inclusion: fileMatch
fileMatchPattern: "src/{ui,state}/**/*"
---
# Crypt design system
- Colours only from CSS variables: --bg #07080A, --surface #0E1116, --bone #E8E2D0, --grave #3A3F4B, --phosphor #7CFFB2, --ember #FF6A3D, --spectral #8B7CFF, --blood #C1121F.
- Fonts are self-hosted: a gothic/engraved display face and a terminal mono. No external font requests.
- Motion is CSS only, each animation under 1.6 s, never blocks input, honours prefers-reduced-motion.
- Every spooky element carries information (toe tag = file facts, stamp = status). No decoration that hides data.
- Accessibility: keyboard reachable, visible focus, aria-live for status, contrast at least 4.5:1.
