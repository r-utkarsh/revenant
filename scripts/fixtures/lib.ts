/**
 * @file        scripts/fixtures/lib.ts
 * @purpose     Byte-building helpers and MANIFEST I/O for the fixture generator.
 * @layer       dev tooling (never imported by src/)
 * @security    Dev-only. Writes only inside fixtures/. No network access.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository root, derived from this file's location (no cwd assumptions). */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FIXTURES_DIR = resolve(REPO_ROOT, 'fixtures');
export const MANIFEST_PATH = resolve(FIXTURES_DIR, 'MANIFEST.json');

/** `generator-only` or `independent:<tool name + version>`. */
export type VerifiedBy = 'generator-only' | `independent:${string}`;

/** One fixture produced by a writer module, before it is written to disk. */
export interface GeneratedFixture {
  path: string;
  formatId: string;
  bytes: Uint8Array;
  notes: string;
}

export interface FixtureEntry {
  /** POSIX path relative to the repo root, e.g. `fixtures/ansi/bbs-art.ans`. */
  path: string;
  formatId: string;
  source: string;
  licence: string;
  sha256: string;
  verifiedBy: VerifiedBy;
  notes?: string;
}

export interface ManifestFile {
  $schema: string;
  description: string;
  fixtures: FixtureEntry[];
}

export const MANIFEST_SCHEMA = 'https://json-schema.org/draft/2020-12/schema';
export const MANIFEST_DESCRIPTION =
  'Revenant fixture manifest. Every file in fixtures/ must have an entry here. ' +
  'Built by scripts/fixtures/generate.ts; checked by scripts/fixtures/verify.ts.';

export function u8(...values: number[]): Uint8Array {
  return new Uint8Array(values);
}

export function u16le(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >>> 8) & 0xff]);
}

export function u32le(value: number): Uint8Array {
  return new Uint8Array([
    value & 0xff,
    (value >>> 8) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 24) & 0xff,
  ]);
}

export function u16be(value: number): Uint8Array {
  return new Uint8Array([(value >>> 8) & 0xff, value & 0xff]);
}

/** ASCII encode; throws on a non-ASCII character so a typo cannot silently corrupt a fixture. */
export function ascii(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0x7f) throw new Error(`ascii(): non-ASCII character at index ${i}: ${text[i]}`);
    out[i] = code;
  }
  return out;
}

/** Fixed-width ASCII field: truncates or pads with `pad` so every record has an exact size. */
export function fixedAscii(text: string, length: number, pad = 0x20): Uint8Array {
  const out = new Uint8Array(length).fill(pad);
  const src = ascii(text);
  out.set(src.subarray(0, length));
  return out;
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`fixture generator: ${message}`);
}

/** Writes bytes under fixtures/, refusing any path that escapes the fixtures directory. */
export function writeFixture(relativePath: string, bytes: Uint8Array): string {
  const fullPath = resolve(REPO_ROOT, relativePath);
  const fixturesPrefix = FIXTURES_DIR + sep;
  assert(
    fullPath.startsWith(fixturesPrefix),
    `refusing to write outside fixtures/: ${relativePath}`,
  );
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, bytes);
  return fullPath;
}

export function readManifest(): ManifestFile {
  if (!existsSync(MANIFEST_PATH)) {
    return {
      $schema: MANIFEST_SCHEMA,
      description: MANIFEST_DESCRIPTION,
      fixtures: [],
    };
  }
  const parsed: unknown = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  assert(
    typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as ManifestFile).fixtures),
    'MANIFEST.json has no fixtures array',
  );
  return parsed as ManifestFile;
}

/** Writes the manifest with a stable key order and entries sorted by path. */
export function writeManifest(entries: FixtureEntry[]): void {
  const sorted = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const manifest: ManifestFile = {
    $schema: MANIFEST_SCHEMA,
    description: MANIFEST_DESCRIPTION,
    fixtures: sorted,
  };
  const normalized = sorted.map((entry) => ({
    path: entry.path,
    formatId: entry.formatId,
    source: entry.source,
    licence: entry.licence,
    sha256: entry.sha256,
    verifiedBy: entry.verifiedBy,
    ...(entry.notes === undefined ? {} : { notes: entry.notes }),
  }));
  writeFileSync(
    MANIFEST_PATH,
    JSON.stringify({ ...manifest, fixtures: normalized }, null, 2) + '\n',
    'utf8',
  );
}
