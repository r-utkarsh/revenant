/**
 * @file        scripts/fixtures/verify.ts
 * @purpose     Checks that every fixture file has a well-formed MANIFEST entry,
 *              that hashes match the bytes on disk, and that no fixture is orphaned.
 * @layer       dev tooling
 * @usage       npm run fixtures:verify   (also runs in CI)
 * @security    Read-only. Never writes.
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { FIXTURES_DIR, MANIFEST_PATH, REPO_ROOT, readManifest } from './lib.ts';

const MAX_FIXTURE_BYTES = 1024 * 1024;
const ALLOWED_LICENCES = ['self-made', 'CC0', 'public-domain', 'CC-BY-4.0'];
const MANIFEST_ONLY = new Set(['MANIFEST.json']);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full));
    } else if (entry.isFile() && !entry.name.endsWith('.md') && !MANIFEST_ONLY.has(entry.name)) {
      out.push(relative(REPO_ROOT, full).split(sep).join('/'));
    }
  }
  return out;
}

function fail(errors: string[], message: string): void {
  errors.push(message);
}

export function verifyFixtures(): { errors: string[]; entries: number; files: number } {
  const errors: string[] = [];
  const manifest = readManifest();
  const entries = Array.isArray(manifest.fixtures) ? manifest.fixtures : [];

  const paths = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    const where = `MANIFEST[${index}]`;
    if (typeof entry.path !== 'string' || !entry.path.startsWith('fixtures/')) {
      fail(errors, `${where}: path must start with 'fixtures/'`);
      continue;
    }
    if (entry.path.includes('..')) fail(errors, `${where}: path must not contain '..'`);
    if (paths.has(entry.path)) fail(errors, `${where}: duplicate path ${entry.path}`);
    paths.add(entry.path);

    if (typeof entry.formatId !== 'string' || entry.formatId.length === 0) {
      fail(errors, `${where}: formatId must be a non-empty string`);
    }
    if (typeof entry.source !== 'string' || entry.source.length === 0) {
      fail(errors, `${where}: source must be a non-empty string`);
    }
    if (
      typeof entry.licence !== 'string' ||
      !ALLOWED_LICENCES.some((allowed) => entry.licence.startsWith(allowed))
    ) {
      fail(
        errors,
        `${where}: licence '${String(entry.licence)}' is not one of ${ALLOWED_LICENCES.join(', ')}`,
      );
    }
    if (typeof entry.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(entry.sha256)) {
      fail(errors, `${where}: sha256 must be 64 lowercase hex characters`);
    }
    if (
      entry.verifiedBy !== 'generator-only' &&
      !(typeof entry.verifiedBy === 'string' && /^independent:.+$/.test(entry.verifiedBy))
    ) {
      fail(errors, `${where}: verifiedBy must be 'generator-only' or 'independent:<tool>'`);
    }

    const fullPath = join(REPO_ROOT, entry.path);
    let bytes: Buffer;
    try {
      bytes = readFileSync(fullPath);
    } catch {
      fail(errors, `${entry.path}: listed in MANIFEST but missing on disk`);
      continue;
    }
    if (bytes.length === 0) fail(errors, `${entry.path}: file is empty`);
    if (bytes.length > MAX_FIXTURE_BYTES) {
      fail(errors, `${entry.path}: ${bytes.length} bytes exceeds the 1 MB fixture budget`);
    }
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== entry.sha256) {
      fail(errors, `${entry.path}: sha256 mismatch (manifest ${entry.sha256.slice(0, 12)}…, disk ${actual.slice(0, 12)}…)`);
    }
    if (statSync(fullPath).size !== bytes.length) {
      fail(errors, `${entry.path}: size changed while reading`);
    }
  }

  const files = walk(FIXTURES_DIR);
  for (const file of files) {
    if (!paths.has(file)) fail(errors, `${file}: on disk but missing from MANIFEST.json`);
  }

  return { errors, entries: entries.length, files: files.length };
}

function main(): void {
  const { errors, entries, files } = verifyFixtures();
  const manifest = readManifest();

  console.log(`fixtures:verify — ${entries} manifest entries, ${files} files in fixtures/`);
  for (const entry of manifest.fixtures) {
    console.log(`  ok  ${entry.path}  ${entry.formatId}  ${entry.sha256.slice(0, 12)}…  ${entry.verifiedBy}`);
  }

  if (errors.length > 0) {
    console.error(`\nfixtures:verify FAILED (${errors.length} problem${errors.length === 1 ? '' : 's'})`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exitCode = 1;
    return;
  }

  console.log(`fixtures:verify OK — every file is hashed, licensed and listed (${MANIFEST_PATH})`);
}

main();
