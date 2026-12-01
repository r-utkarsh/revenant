// Read-only live check of a deployed Revenant against vercel.json and vendor.lock. GET requests only,
// plus one POST /api/note with an empty JSON object to see the switched-off answer.
// Usage: node scripts/live-check.mjs https://example.vercel.app  (run from the repo root; Node 18+)
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const base = process.argv[2]?.replace(/\/$/, '');
if (!base || !/^https:\/\/[a-z0-9.-]+$/.test(base)) { console.error('usage: node scripts/live-check.mjs https://host'); process.exit(2); }
const cfg = JSON.parse(readFileSync('vercel.json', 'utf8'));
const lock = readFileSync('vendor.lock', 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/\s+/));

// Same matching as Vercel's path-to-regexp for the three rules in vercel.json.
const rules = cfg.headers.map((r) => ({ re: new RegExp(`^${r.source}$`), headers: Object.fromEntries(r.headers.map((h) => [h.key.toLowerCase(), h.value])) }));
const expectedFor = (path) => {
  const out = {};
  for (const r of rules) if (r.re.test(path)) Object.assign(out, r.headers);
  return out;
};

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`); };
const get = (path, init = {}) => fetch(base + path, { redirect: 'manual', ...init, headers: { Origin: 'null', ...(init.headers ?? {}) } });

for (const path of ['/', '/index.html', '/sandbox/flash.html', '/sandbox/flash.js', '/ruffle/ruffle.js']) {
  const res = await get(path);
  const want = expectedFor(path === '/' ? '/' : path);
  const wrong = Object.entries(want).filter(([k, v]) => res.headers.get(k) !== v).map(([k, v]) => ({ header: k, want: v.slice(0, 60), got: (res.headers.get(k) ?? '(missing)').slice(0, 60) }));
  check(`${path}: status ${res.status}, every vercel.json header present and exact`, res.status === 200 && wrong.length === 0, wrong.length ? wrong : `${Object.keys(want).length} headers`);
}

// Ruffle files: CORS for the opaque-origin sandbox, the right MIME type, and the exact vendored bytes.
for (const [sha, file] of lock.filter(([, f]) => /\.(wasm|js)$/.test(f ?? '') && f.startsWith('ruffle/'))) {
  const res = await get(`/${file}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const digest = createHash('sha256').update(bytes).digest('hex');
  const mime = res.headers.get('content-type') ?? '';
  const mimeOk = file.endsWith('.wasm') ? mime.startsWith('application/wasm') : /javascript/.test(mime);
  check(`/${file}: 200, ACAO *, CORP cross-origin, ${file.endsWith('.wasm') ? 'application/wasm' : 'JavaScript'}, sha256 matches vendor.lock`,
    res.status === 200 && res.headers.get('access-control-allow-origin') === '*' && res.headers.get('cross-origin-resource-policy') === 'cross-origin' && mimeOk && digest === sha,
    { status: res.status, mime, shaMatches: digest === sha, bytes: bytes.length });
}

// vercel.json sends no ACAO outside /ruffle/, but Vercel's CDN adds `Access-Control-Allow-Origin: *` to every
// static file by itself (seen on revenant-ten.vercel.app, 2026-12-02). That is platform behaviour for public
// static content, so it is reported as a note, not a failure. The function endpoint must not have it.
for (const path of ['/', '/sandbox/flash.html']) {
  const res = await get(path);
  console.log(`NOTE  ${path}: Access-Control-Allow-Origin is ${res.headers.get('access-control-allow-origin') ?? 'absent'} (platform default for static files)`);
}
const apiAcao = (await get('/api/note')).headers.get('access-control-allow-origin');
check('/api/note sends no Access-Control-Allow-Origin', apiAcao === null, apiAcao ?? 'absent');

// A missing Ruffle file must be a 404, not index.html with 200.
const missing = await get('/ruffle/does-not-exist.wasm');
check('/ruffle/does-not-exist.wasm is not served the app shell', missing.status === 404 || !(await missing.clone().text()).includes('<div id="root"'), { status: missing.status, type: missing.headers.get('content-type') });

// API: off by default.
const api = await get('/api/note', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: '{}' });
const apiBody = (await api.text()).slice(0, 80);
check('/api/note POST answers a generic error while NOTE_ENABLED is unset', [400, 503].includes(api.status) && !/stack|at \w+ \(|NOTE_|Upstash|key/i.test(apiBody), { status: api.status, body: apiBody });
const apiGet = await get('/api/note');
check('/api/note GET is refused', apiGet.status === 405 || apiGet.status === 404, { status: apiGet.status });

// Fonts and bundle: self-hosted, no third-party hosts referenced by the shell.
const html = await (await get('/')).text();
const hosts = [...html.matchAll(/(?:src|href)=["'](https?:)?\/\/([^/"']+)/g)].map((m) => m[2]);
check('index.html references no third-party host', hosts.length === 0, hosts);

console.log(`\n${results.filter(Boolean).length}/${results.length} live checks passed on ${base}`);
process.exit(results.every(Boolean) ? 0 : 1);
