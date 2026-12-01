#!/usr/bin/env node
// CI guard (security contract rule 14): every file listed in vendor.lock must exist under public/
// with exactly the recorded SHA-256, every .js/.wasm under public/ruffle/ must be listed, and so
// must every font file under public/fonts/.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entries = readFileSync(resolve(root, 'vendor.lock'), 'utf8')
  .split(/\r?\n/)
  .filter((line) => line.trim() && !line.startsWith('#'))
  .map((line) => {
    const [sha256, path] = line.trim().split(/\s+/);
    return { sha256, path };
  });

const errors = [];
for (const { sha256, path } of entries) {
  const file = resolve(root, 'public', path);
  if (!existsSync(file)) {
    errors.push(`${path}: listed in vendor.lock but missing (is public/ruffle committed?)`);
    continue;
  }
  const actual = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (actual !== sha256) errors.push(`${path}: sha256 ${actual} does not match vendor.lock ${sha256}`);
}
const listed = new Set(entries.map((e) => e.path));
const ruffleDir = resolve(root, 'public/ruffle');
for (const name of existsSync(ruffleDir) ? readdirSync(ruffleDir) : []) {
  if (/\.(js|wasm)$/.test(name) && !listed.has(`ruffle/${name}`)) errors.push(`ruffle/${name}: not listed in vendor.lock`);
}
const fontsDir = resolve(root, 'public/fonts');
for (const name of existsSync(fontsDir) ? readdirSync(fontsDir) : []) {
  if (/\.(ttf|otf|woff2?)$/i.test(name) && !listed.has(`fonts/${name}`)) errors.push(`fonts/${name}: not listed in vendor.lock`);
}

if (errors.length > 0) {
  console.error('check-vendor: vendored files do not match vendor.lock:');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`check-vendor: ${entries.length} vendored files match vendor.lock`);
