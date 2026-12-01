#!/usr/bin/env node
// CI guard (security contract rule 17): fail if the deploy headers in vercel.json change.
// The whole header set is compared, not only the CSP. To change a header deliberately, update
// EXPECTED here in the same commit and say why in docs/SECURITY.md.
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const vercelJson = JSON.parse(readFileSync(resolve(__dirname, '../vercel.json'), 'utf8'));

const COMMON = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};
const PERMISSIONS = 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=()';

const EXPECTED = {
  // The app: blueprint section 18.3, unchanged.
  '/((?!sandbox/|ruffle/).*)': {
    'Content-Security-Policy':
      "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; style-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    ...COMMON,
    'Permissions-Policy': PERMISSIONS,
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
  },
  // Flash sandbox document (section 18.4): framed by the app only; Ruffle needs inline styles for
  // its shadow DOM; connect-src is further locked to 'none' by flash.js before any SWF runs.
  '/sandbox/(.*)': {
    'Content-Security-Policy':
      "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src blob:; connect-src 'self'; img-src blob: data:; media-src blob:; font-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    ...COMMON,
    'Permissions-Policy': PERMISSIONS,
    'Cross-Origin-Resource-Policy': 'cross-origin',
  },
  // Ruffle runtime files: loaded by the opaque-origin sandbox frame, so they must allow that origin.
  '/ruffle/(.*)': {
    ...COMMON,
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Access-Control-Allow-Origin': '*',
  },
};

const errors = [];
const rules = vercelJson.headers ?? [];
const seen = new Set();
for (const rule of rules) {
  if (!Object.hasOwn(EXPECTED, rule.source)) {
    errors.push(`unexpected header rule for source ${JSON.stringify(rule.source)}`);
    continue;
  }
  seen.add(rule.source);
  const actual = Object.fromEntries((rule.headers ?? []).map((h) => [h.key, h.value]));
  const expected = EXPECTED[rule.source];
  for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    if (actual[key] !== expected[key]) {
      errors.push(`${rule.source} ${key}: expected ${JSON.stringify(expected[key])}, got ${JSON.stringify(actual[key])}`);
    }
  }
}
for (const source of Object.keys(EXPECTED)) {
  if (!seen.has(source)) errors.push(`missing header rule for source ${JSON.stringify(source)}`);
}
if (vercelJson.installCommand !== 'npm ci') errors.push('installCommand must be "npm ci" (security contract rule 12)');

if (errors.length > 0) {
  console.error('check-headers: deploy headers changed unexpectedly:');
  for (const e of errors) console.error(`  - ${e}`);
  console.error('If this is intentional, update EXPECTED in scripts/check-headers.js and docs/SECURITY.md.');
  process.exit(1);
}
console.log(`check-headers: ${rules.length} header rules OK`);
