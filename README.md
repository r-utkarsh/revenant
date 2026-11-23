# Revenant

> Drop a dead file. Watch it walk again.

A fully client-side web app that identifies files from dead software, resurrects them in the browser, and exports them to modern formats with a preservation report. Files never leave your browser.

## Formats

| Format | Handler | Status |
|--------|---------|--------|
| Macromedia/Adobe Flash (.swf) | flash | 🔲 C1 |
| Lotus 1-2-3 / dBase / SYLK (.wk1, .dbf, .slk) | spreadsheet | 🔲 C2 |
| Tracker music (.mod, .xm, .s3m, .it) | tracker | 🔲 C3 |
| ANSI/BBS art (.ans, .asc, .diz, .nfo) | ansi | 🔲 C4 |
| PCX / TGA images (.pcx, .tga) | images | 🔲 C5 |

## How to run

```bash
npm install
npm run dev
```

Requires Node 20+.

## How to add a handler

1. Create `src/handlers/<id>/` with `index.ts sniff.ts decode.ts View.tsx exporters.ts`.
2. `index.ts` calls `register(handler)` from `src/core/registry`.
3. Add at least two fixtures to `fixtures/<id>/` and entries in `fixtures/MANIFEST.json`.
4. Write sniff positive/negative tests, golden tests per fixture, and a corrupt-file test.
5. Add a row to this table and an entry to `docs/KIRO_LOG.md`.

See `.kiro/steering/handler-contract.md` for the full contract.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Licence

MIT — see [LICENSE](LICENSE).
