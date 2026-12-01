# Fixtures

Every file here is **self-made** by `scripts/fixtures/generate.ts`. Nothing is
downloaded, so every fixture is reproducible byte for byte and its licence is
unambiguous (project-authored, MIT like the rest of the repo).

```bash
npm run fixtures:build    # regenerate every file + fixtures/MANIFEST.json
npm run fixtures:verify   # hashes, licences, manifest completeness (runs in CI)
```

`MANIFEST.json` entries carry `path`, `formatId`, `source`, `licence`, `sha256`,
`verifiedBy` and a short `notes` line.

`verifiedBy` is either:

- `generator-only` — no independent decoder has read this file yet, or
- `independent:<tool + version>` — a third-party decoder actually parsed it and
  agreed with the generator (see below).

Nothing is ever marked independent unless the check was really run. The exact
commands and results are recorded in `scripts/fixtures/generate.ts` next to the
`INDEPENDENT_CHECKS` map.

## What is here

| File | Format | What it exercises |
|------|--------|-------------------|
| `ansi/bbs-art.ans` | ansi | 80x13 logon screen, CP437 box drawing + blocks, blink/iCE row, `ESC[K`, SAUCE v00 (title/author/group), `0x1A` EOF marker before the SAUCE record |
| `ansi/dialup-menu.ans` | ansi | 80x11 menu, background SGR colours, cursor addressing, `ESC[s`/`ESC[u`, `ESC[K`, **no** SAUCE record |
| `images/bones-8bit.pcx` | pcx | 64x48, 8bpp, 1 plane, RLE, 256-colour palette in the `0x0C` trailer |
| `images/bones-4bit.pcx` | pcx | 48x32, 4bpp, 1 plane, RLE, 16-colour EGA palette in the 128-byte header |
| `images/bones-raw.tga` | tga | 64x48 type 2 uncompressed, 24bpp, top-left origin, `TRUEVISION-XFILE` footer |
| `images/bones-rle.tga` | tga | 48x48 type 10 RLE, 24bpp, **bottom-left** origin (rows flipped on disk) |
| `images/bones-paletted.tga` | tga | 48x32 type 1 colour-mapped, 8bpp indices, 256-entry 24bpp colour map |
| `tracker/jingle.mod` | mod | 31-sample 4-channel ProTracker module, 1 pattern, C-2/E-2/G-2/C-3 notes, speed 6, `M.K.` at offset 1080 |
| `tracker/greetings.mod` | mod | 2 patterns / 3 orders, sample names carry a BBS greeting (metadata + scroller test) |
| `flash/hello-fws.swf` | swf | uncompressed FWS v6, 550x400 @ 24fps, 2 frames, DefineShape rectangle placed then moved |
| `flash/hello-cws.swf` | swf | same movie, zlib-compressed CWS |
| `flash/corrupt-cws.swf` | swf | valid CWS header (declared length 97) + only the first 12 bytes of the zlib stream; must decode as a corrupt body and never start the player |
| `flash/purple-stage.swf` | swf | uncompressed FWS v6, 320x240 @ 12fps, 1 frame, SetBackgroundColor `#8020C0` only (render check in `npm run e2e`) |
| `spreadsheet/vendors.dbf` | dbf | dBASE III, 4 fields (C/N), 3 records, CP1252 language driver, `0x1A` EOF |
| `spreadsheet/dos-names.dbf` | dbf | dBASE III, CP437 language driver, a NAME field containing byte `0x82` (e-acute) |
| `spreadsheet/vendors.slk` | slk | `ID;P` SYLK text, 4x4 grid, CRLF line endings, `E` terminator |

The image fixtures all draw the same deterministic "crypt" motif (phosphor
frame, ember moon, bone headstone, grave ground), so a decode bug shows up as a
wrong colour or a flipped row rather than as noise.

## Independent cross-checks: what to run, and what was run

| Format | Recommended independent check | Actually run (2026-11-23) | Result |
|--------|-------------------------------|---------------------------|--------|
| ansi | `ansilove` / PabloDraw, or load in a real BBS terminal | nothing available on this machine | `generator-only`. Note: the C4 decoder is **not** an independent check. |
| pcx (8bpp) | `python -c` + Pillow, or GIMP | **Pillow 12.2.0** | Decodes 64x48 `P`; frame/moon/stone/ground pixels match the palette exactly |
| pcx (4bpp) | ImageMagick `magick identify -verbose`, GIMP, XnView | Pillow **cannot** open 4bpp PCX at all (`unknown PCX mode` for every 4-bit file); hand-decoded instead | `generator-only`; hand-decode matches all four landmarks (RLE + nibble order self-consistent) |
| tga | Pillow, GIMP, `ffmpeg` | **Pillow 12.2.0** | All three TGA variants decode and match landmarks, including the bottom-left RLE origin flip |
| mod | OpenMPT (open and play), `openmpt123`, `ffprobe` | **libopenmpt via FFmpeg/ffprobe 8.1.1** | `format_name=libopenmpt`, 48 kHz stereo; duration 7.68 s (jingle) and 23.04 s (greetings = 3 patterns x 64 rows x 6 ticks x 20 ms) |
| swf | **Ruffle** (the real target), `swfdump`, `ffplay` | FFmpeg's `swf` demuxer rejects shape-only movies (`could not find codec parameters`); structural tag walk is clean and CWS decompresses to the identical body. `npm run e2e` boots hello-fws, hello-cws and purple-stage in the pinned Ruffle 0.8.0 (target player, not an independent decoder) | `generator-only` |
| dbf | `soffice --headless --convert-to csv`, Gnumeric `ssconvert`, Python `dbfread` | none installed | `generator-only` |
| slk | `soffice --headless --convert-to csv`, Gnumeric `ssconvert` | none installed | `generator-only` |

Cross-check commands used (Windows, Node 24.16.0):

```bash
python "$TEMP/revenant_fixture_check.py" .     # Pillow: 4 images, exact RGB assertions
python "$TEMP/revenant_sanity.py" .            # 4bpp PCX hand-decode + SWF tag walk
ffprobe -show_entries format=format_name,duration fixtures/tracker/jingle.mod
```

## Deliberately not generated yet

- **Lotus WK1** — the record layout (cell-address bit packing, cell record
  payloads) is not confirmed from a primary source here, and the handler
  contract forbids guessing offsets. The `handler-spreadsheet` spec will pin it
  against the SheetJS version we vendor, then the writer lands with C2.
- **XM / S3M / IT** — tracker sniff fixtures for the secondary formats; the C3
  spec adds them alongside its sniffer.
- **Negative fixtures** (a PNG renamed `.pcx`, a text file renamed `.swf`) are
  synthesised in the identify tests instead of stored on disk.

## Adding a fixture

1. Add a writer under `scripts/fixtures/writers/` and wire it into
   `buildAllFixtures()`.
2. Run `npm run fixtures:build` — `MANIFEST.json` is regenerated for you.
3. Run an independent cross-check, then add it to `INDEPENDENT_CHECKS` with the
   tool name and version, and record the command + result in this file.
4. Run `npm run fixtures:verify`.