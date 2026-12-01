#!/usr/bin/env node
// Dev tool: serves dist/ on 127.0.0.1 with the headers from vercel.json, so the production build
// can be tested in a real browser under the real CSP. Node built-ins only; loopback only.
// Header sources are treated as anchored regular expressions, which covers the patterns used in
// vercel.json ("/(...)" groups and a negative lookahead). It is not a full path-to-regexp port.
//
//   node scripts/serve-dist.mjs            (port 8791, or REVENANT_PORT)
import http from 'node:http';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dist = resolve(root, 'dist');
const port = Number(process.env.REVENANT_PORT || 8791);
const vercel = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8'));
const rules = (vercel.headers ?? []).map((rule) => ({ re: new RegExp(`^${rule.source}$`), headers: rule.headers }));
const mime = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'], ['.wasm', 'application/wasm'], ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'], ['.json', 'application/json; charset=utf-8'], ['.woff2', 'font/woff2'],
]);

function headersFor(pathname) {
  const out = {};
  for (const rule of rules) {
    if (rule.re.test(pathname)) for (const h of rule.headers) out[h.key] = h.value;
  }
  return out;
}

/** Runs api/note.ts like Vercel would (needs `node --import tsx`; otherwise answers 501). */
async function serveApi(req, res, url, log) {
  let mod;
  try {
    mod = await import('../api/note.ts');
  } catch {
    log(501);
    res.writeHead(501, { 'Content-Type': 'text/plain; charset=utf-8' }).end('api needs: node --import tsx scripts/serve-dist.mjs');
    return;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 65536) break; // the handler enforces its own 4 KB cap; this only bounds memory
    chunks.push(chunk);
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  const request = new Request(`http://127.0.0.1:${port}${url.pathname}${url.search}`, {
    method: req.method,
    headers,
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
  });
  const response = await mod.default.fetch(request);
  log(response.status);
  res.writeHead(response.status, { ...Object.fromEntries(response.headers), ...headersFor(url.pathname) });
  res.end(Buffer.from(await response.arrayBuffer()));
}

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://127.0.0.1');
  } catch {
    res.writeHead(400).end();
    return;
  }
  const log = (status) =>
    console.log(`${new Date().toISOString()} ${req.method} ${url.pathname}${url.search} origin=${req.headers.origin ?? '-'} status=${status}`);
  if (url.pathname === '/api/note') {
    serveApi(req, res, url, log).catch(() => {
      log(500);
      if (!res.headersSent) res.writeHead(500).end();
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    log(405);
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    log(400);
    res.writeHead(400).end();
    return;
  }
  let file = resolve(dist, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (file !== dist && !file.startsWith(dist + sep)) {
    log(403);
    res.writeHead(403).end();
    return;
  }
  try {
    if (statSync(file).isDirectory()) file = resolve(file, 'index.html');
    statSync(file);
  } catch {
    log(404);
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...headersFor(url.pathname) }).end('Not found');
    return;
  }
  log(200);
  res.writeHead(200, {
    'Content-Type': mime.get(extname(file).toLowerCase()) ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
    ...headersFor(url.pathname),
  });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).pipe(res);
});

// WebSocket upgrades never reach the request handler; log them so the e2e can prove none arrived.
server.on('upgrade', (req, socket) => {
  console.log(` UPGRADE  origin=`);
  socket.destroy();
});
server.listen(port, '127.0.0.1', () => console.log(`serve-dist: http://127.0.0.1:${port}/ (loopback only)`));
server.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
