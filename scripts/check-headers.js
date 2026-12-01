#!/usr/bin/env node
// CI guard (security contract rule 17): fail if the deploy headers in vercel.json change.
// The whole header set is compared, not only the CSP. To change a header deliberately, update
// EXPECTED here in the same commit and say why in docs/SECURITY.md.
// When dist/ exists it also serves the build on loopback and fetches the real Ruffle files.
// No request leaves 127.0.0.1.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import net from 'node:net';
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

// Live check: serve dist/ with the same headers (scripts/serve-dist.mjs, loopback only) and fetch
// the real Ruffle files the way the opaque-origin sandbox frame does (Origin: null). This catches
// a missing or misnamed .wasm, a wrong MIME type, and CORS headers leaking onto the app or API.
const dist = resolve(__dirname, '../dist');
if (!existsSync(resolve(dist, 'index.html'))) {
  if (process.env.CI === 'true') {
    console.error('check-headers: dist/ is missing; run `npm run build` before this check in CI.');
    process.exit(1);
  }
  console.log('check-headers: dist/ not built, live HTTP check skipped (run `npm run build` first).');
  process.exit(0);
}
await liveCheck();

async function freePort() {
  return new Promise((resolvePort, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolvePort(port));
    });
  });
}

async function liveCheck() {
  const port = await freePort();
  const server = spawn(process.execPath, [resolve(__dirname, 'serve-dist.mjs')], {
    env: { ...process.env, REVENANT_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stop = () => {
    if (server.exitCode === null) server.kill();
  };
  const live = [];
  try {
    await new Promise((ready, fail) => {
      const timer = setTimeout(() => fail(new Error('serve-dist did not start within 10 s')), 10000);
      server.stdout.on('data', (chunk) => {
        if (String(chunk).includes('serve-dist:')) {
          clearTimeout(timer);
          ready();
        }
      });
      server.once('exit', (code) => {
        clearTimeout(timer);
        fail(new Error(`serve-dist exited early (code ${code})`));
      });
    });
    const base = `http://127.0.0.1:${port}`;
    const get = (path) => fetch(`${base}${path}`, { headers: { Origin: 'null' }, redirect: 'manual' });

    const wasmFiles = readdirSync(resolve(dist, 'ruffle')).filter((name) => name.endsWith('.wasm'));
    if (wasmFiles.length === 0) live.push('dist/ruffle has no .wasm file');
    for (const name of [...wasmFiles, 'ruffle.js']) {
      const path = `/ruffle/${name}`;
      const res = await get(path);
      const body = await res.arrayBuffer();
      const expectType = name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript';
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
      if (res.status !== 200) live.push(`${path}: status ${res.status}, expected 200`);
      if (type !== expectType) live.push(`${path}: content-type ${JSON.stringify(type)}, expected ${expectType}`);
      if (res.headers.get('access-control-allow-origin') !== '*') live.push(`${path}: Access-Control-Allow-Origin is not *`);
      if (res.headers.get('cross-origin-resource-policy') !== 'cross-origin') live.push(`${path}: Cross-Origin-Resource-Policy is not cross-origin`);
      if (body.byteLength !== statSync(resolve(dist, 'ruffle', name)).size) live.push(`${path}: body size differs from the file on disk`);
    }
    const missing = await get('/ruffle/does-not-exist.wasm');
    await missing.arrayBuffer();
    if (missing.status !== 404) live.push(`/ruffle/does-not-exist.wasm: status ${missing.status}, expected 404`);

    // CORS must stay off everything that is not the public Ruffle runtime.
    for (const path of ['/', '/index.html', '/sandbox/flash.html', '/api/note']) {
      const res = await get(path);
      await res.arrayBuffer();
      if (res.headers.has('access-control-allow-origin')) live.push(`${path}: must not send Access-Control-Allow-Origin`);
    }
    const app = await get('/');
    await app.arrayBuffer();
    if (!app.headers.get('content-security-policy')?.includes("frame-ancestors 'none'")) live.push('/: app CSP missing');
  } finally {
    stop();
  }
  if (live.length > 0) {
    console.error('check-headers: live HTTP check failed:');
    for (const e of live) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log('check-headers: live HTTP check OK (Ruffle .wasm/.js served with CORS; app, sandbox and /api/note without)');
}
