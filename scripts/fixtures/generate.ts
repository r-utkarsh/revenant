/**
 * @file        scripts/fixtures/generate.ts
 * @purpose     Builds every Revenant fixture deterministically and rewrites
 *              fixtures/MANIFEST.json with fresh SHA-256 hashes.
 * @layer       dev tooling
 * @usage       npm run fixtures:build
 * @security    Dev-only. Writes only inside fixtures/. No network access.
 */

import {
  assert,
  sha256Hex,
  writeFixture,
  writeManifest,
  type FixtureEntry,
  type GeneratedFixture,
  type VerifiedBy,
} from './lib.ts';
import { buildAnsiFixtures } from './writers/ansi.ts';
import { buildDbfFixtures } from './writers/dbf.ts';
import { buildModFixtures } from './writers/mod.ts';
import { buildPcxFixtures } from './writers/pcx.ts';
import { buildSwfFixtures } from './writers/swf.ts';
import { buildSylkFixtures } from './writers/sylk.ts';
import { buildTgaFixtures } from './writers/tga.ts';

/**
 * Independent cross-checks that have actually been run, per fixture.
 * Only add an entry after running the checker yourself; see fixtures/README.md.
 * Anything absent is recorded as `generator-only`.
 *
 * Evidence (run 2026-11-23 on Windows, Node 24.16.0):
 *   Pillow 12.2.0 — python "$TEMP/revenant_fixture_check.py" .
 *     Decodes all four checked images and matches the motif landmarks exactly
 *     (frame / moon / stone / ground). Covers PCX trailer palette, TGA RLE,
 *     the TGA origin bit and the colour-mapped TGA.
 *     Note: Pillow's PCX plugin cannot open any 4bpp PCX ("unknown PCX mode"),
 *     so bones-4bit.pcx stays generator-only (hand-checked instead).
 *   FFmpeg/ffprobe 8.1.1 with libopenmpt:
 *     ffprobe -show_entries format=format_name,duration fixtures/tracker/*.mod
 *     → format_name=libopenmpt, duration=7.68 / 23.04, 48 kHz stereo.
 *     FFmpeg's swf demuxer needs an audio/video stream, so it rejects a
 *     shape-only movie; the SWF fixtures stay generator-only until the
 *     spike/ruffle branch plays them.
 */
const INDEPENDENT_CHECKS: Record<string, VerifiedBy> = {
  'fixtures/images/bones-8bit.pcx': 'independent:Pillow 12.2.0',
  'fixtures/images/bones-raw.tga': 'independent:Pillow 12.2.0',
  'fixtures/images/bones-rle.tga': 'independent:Pillow 12.2.0',
  'fixtures/images/bones-paletted.tga': 'independent:Pillow 12.2.0',
  'fixtures/tracker/jingle.mod': 'independent:libopenmpt via FFmpeg 8.1.1',
  'fixtures/tracker/greetings.mod': 'independent:libopenmpt via FFmpeg 8.1.1',
};

const SOURCE = 'self-made by scripts/fixtures/generate.ts (no third-party content)';
const LICENCE = 'self-made by the project; MIT (see LICENSE)';

export function buildAllFixtures(): GeneratedFixture[] {
  return [
    ...buildAnsiFixtures(),
    ...buildPcxFixtures(),
    ...buildTgaFixtures(),
    ...buildModFixtures(),
    ...buildSwfFixtures(),
    ...buildDbfFixtures(),
    ...buildSylkFixtures(),
  ];
}

function main(): void {
  const fixtures = buildAllFixtures();
  const seen = new Set<string>();

  const entries: FixtureEntry[] = fixtures.map((fixture) => {
    assert(!seen.has(fixture.path), `duplicate fixture path: ${fixture.path}`);
    seen.add(fixture.path);
    assert(fixture.bytes.length > 0, `fixture is empty: ${fixture.path}`);
    assert(
      fixture.bytes.length <= 1024 * 1024,
      `fixture exceeds 1 MB (keep fixtures small): ${fixture.path}`,
    );
    writeFixture(fixture.path, fixture.bytes);
    return {
      path: fixture.path,
      formatId: fixture.formatId,
      source: SOURCE,
      licence: LICENCE,
      sha256: sha256Hex(fixture.bytes),
      verifiedBy: INDEPENDENT_CHECKS[fixture.path] ?? 'generator-only',
      notes: fixture.notes,
    };
  });

  writeManifest(entries);

  const bytes = entries.reduce(
    (sum, entry, index) => sum + fixtures[index].bytes.length,
    0,
  );
  const independent = entries.filter((entry) => entry.verifiedBy !== 'generator-only').length;

  console.log(`fixtures:build wrote ${entries.length} files, ${bytes} bytes total`);
  console.log(`  verifiedBy: generator-only=${entries.length - independent}, independent=${independent}`);
  for (const entry of entries) {
    console.log(`  ${entry.path}  ${entry.formatId}  ${entry.sha256.slice(0, 12)}…  ${entry.verifiedBy}`);
  }
  console.log('  manifest: fixtures/MANIFEST.json');
}

main();
