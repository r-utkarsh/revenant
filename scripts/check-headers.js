#!/usr/bin/env node
// CI guard: fail if the CSP in vercel.json changes unexpectedly.
// Update EXPECTED_CSP here (and only here) when a deliberate change is made.
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const vercelJson = JSON.parse(
  readFileSync(resolve(__dirname, '../vercel.json'), 'utf8'),
);

const EXPECTED_CSP =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; style-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const catchAll = vercelJson.headers?.find((h) => h.source === '/(.*)');
if (!catchAll) {
  console.error('check-headers: no catch-all header rule found in vercel.json');
  process.exit(1);
}

const cspHeader = catchAll.headers?.find(
  (h) => h.key === 'Content-Security-Policy',
);
if (!cspHeader) {
  console.error('check-headers: Content-Security-Policy header missing from vercel.json');
  process.exit(1);
}

if (cspHeader.value !== EXPECTED_CSP) {
  console.error('check-headers: CSP has changed unexpectedly.');
  console.error('  Expected:', EXPECTED_CSP);
  console.error('  Got:     ', cspHeader.value);
  console.error('If this change is intentional, update EXPECTED_CSP in scripts/check-headers.js.');
  process.exit(1);
}

console.log('check-headers: CSP OK');
