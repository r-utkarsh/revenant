# Revenant design system: the Crypt

Source of truth for the visual design. The approved mockups are the 14 artboards supplied on
2026-11-30 (Onboarding, Drop + Gallery, Dropzone states, Autopsy confident / pick / unidentified,
Reanimation, Decoding + failure, five viewers, Morgue drawer, phone layouts). Tokens and component
classes live in `src/index.css`; Tailwind maps the tokens in `tailwind.config.ts`.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--bg` | #07080A | page ground |
| `--surface` | #0E1116 | panels, cards, drawer |
| `--bone` | #E8E2D0 | primary text; the toe tag's paper |
| `--ash` | #C9C4B1 | secondary text |
| `--muted` | #A8A391 | labels, captions, timestamps (7.93:1 on --bg, 7.49:1 on --surface, measured) |
| `--grave` | #3A3F4B | rules and panel borders only, never text |
| `--ghost` | #7C8190 | ghost button and toggle borders |
| `--track` | #1A1E26 | meter tracks |
| `--phosphor` | #7CFFB2 | primary action, focus ring, spreadsheets, Full fidelity |
| `--ember` | #FF6A3D | Flash accent, warnings, Partial fidelity, Clear the Morgue |
| `--spectral` / `--spectral-soft` | #8B7CFF / #B3A9FF | tracker accent, pick mode, decoding |
| `--blood` | #C1121F | DECEASED / UNKNOWN stamp, failure borders |
| `--embalm` | #0A6B3A | REVENANT stamp on paper |
| `--tag-ink` | #4A4A40 | small caps on the toe tag |
| `--lotus-soft` / `--lotus-rule` | #8FD9AE / #1F3A2C | spreadsheet status lines and grid rules |
| `--checker` | #14181F | image transparency checkerboard |
| `--lightning` | #F4F1E6 | the two reanimation flashes |

## Measured contrast

Measured by `npm run e2e` (WCAG 2.x formula over composited computed colours, 14 screens, Chrome 158) on 2026-12-01. Every visible text element passes 4.5:1 (3:1 for large text). Lowest pairs: `--blood` stamp on the tag paper 4.81:1, `--embalm` stamp on paper 5.11:1, `--spectral` on `--surface` 5.79:1, `--bg` on `--spectral` (Play button) 6.13:1, `--ember` on `--surface` 6.65:1, `--tag-ink` on paper 6.92:1. The per-element numbers are in `dist/e2e-results.json` under `a11y`.

## Type

Self-hosted (`public/fonts`, OFL 1.1, pinned in `vendor.lock`):

- **IM Fell English**: display headings and the wordmark (`.disp`).
- **IBM Plex Mono** 400 / 600: body, labels, buttons. 14 px base, line-height 1.5, tabular numerals.
- **VT323**: terminal text in the spreadsheet grid, sample-name line and gallery sketches (`.term`).

Labels (`.lbl`) are 12 px uppercase, 0.12em tracking, `--muted`.

## Components

- **Header bar**: wordmark, step progress (Welcome, Drop, Autopsy, Reanimate, Viewer; the current
  step has a phosphor border and `aria-current`), Morgue button with count, and the privacy promise,
  which opens an in-app "What this means" explainer. On phones the steps hide and the promise
  shrinks to its lock icon.
- **Buttons** (`.btn`): primary phosphor, `.btn-ghost`, `.btn-quiet`, `.btn-ember` (Flash),
  `.btn-spectral` (tracker), `.btn-danger`. 44 px minimum height, uppercase, square corners.
  Disabled buttons turn dashed and muted.
- **Toggles** (`.toggle`): state lives in `aria-pressed`; `.toggle-fill` fills when on (image zoom).
- **Toe tag**: rotated paper (-2deg) with a punched hole and a hard black offset shadow; dashed rows
  of facts; the stamp is the status. The viewer uses the flat mini tag.
- **Meters**: 10 to 12 px, `--track` with a coloured fill, always with an ARIA role and value.
- **Panels** (`.panel`): `--surface` with a 1 px `--grave` border; failure panels switch the
  border to `--blood` or `--ember`.

## Screens

- Drop page: drop zone (idle dashed phosphor, dragging solid with glow, reading with a three-step
  checklist, rejected in blood), then Gallery beside the recent Morgue.
- Autopsy: toe tag left; right column by mode (confident, pick with radio candidates and "Or
  choose another format", unidentified with a plain checklist).
- Viewer: format view left, details right (mini tag, Facts, Fidelity, Embalm, Archaeologist
  note). Below `md` the columns become View / Facts / Embalm tabs.

## Motion

CSS only, honours `prefers-reduced-motion`. The reanimation is the one authored moment: the tag
swings in, two lightning flashes (80 ms on, 120 ms off), the stamp turns DECEASED to REVENANT
(announced through `aria-live`), then a 0.4 s scanline wipe reveals the viewer; 1.5 s in total.
Reduced motion replaces it with a 150 ms fade. The decoding spinner stops under reduced motion.

## Deliberate departures from the mockups

The mockups also show features this build does not have. They are left out rather than drawn as
non-working chrome:

- Flash "Scale to fit" and "Pixelated" toggles; ANSI "Modem speed" slider and "Replay".
- Tracker pattern table, row counter and channel meters (the decoder exposes no per-row timeline
  and the WAV is a mono mix).
- The fake Lotus menu line and "virtualised window" copy in the spreadsheet view (the view draws at
  most 500 x 64 cells and says so).
- "Forensic view · coming" on the unidentified Autopsy, and Lotus 1-2-3 in the format lists (WK1 is
  deferred).

Copy was changed only where the mockup would have been untrue here: the AI-note consent says that
metadata leaves the browser (security contract rule 18); the sandbox notice appears only once the
player has really started; the drop zone hint reads "or drag it here" (Tab order does not reach the
picker first); the image palette strip counts the colours actually used; and the Morgue says
"the newest 50 are shown" (nothing is pruned).
