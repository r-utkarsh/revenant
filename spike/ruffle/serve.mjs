/**
 * Static server for the Ruffle sandbox spike.
 *
 * It serves the repository root read-only on 127.0.0.1 and sends the same CSP
 * that vercel.json sends, so what we measure here is what production would do.
 * GET/HEAD only; no directory listing; path traversal rejected.
 */

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
const PORT = Number(process.env.PORT ?? 8787);
const HOST = '127.0.0.1';

/** Verbatim from vercel.json so the spike cannot drift from production. */
export const CSP =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; " +
  "connect-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; " +
  "style-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; " +
  "frame-ancestors 'none'";

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.swf', 'application/x-shockwave-flash'],
  ['.json', 'application/json'],
  ['.png', 'image/png'],
  ['.md', 'text/plain; charset=utf-8'],
]);

function resolveSafe(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]).replace(/^\/+/, '');
  const full = resolve(REPO_ROOT, clean);
  const prefix = REPO_ROOT + sep;
  if (full !== REPO_ROOT && !full.startsWith(prefix)) return null;
  return full;
}

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end('method not allowed');
    return;
  }
  const target = resolveSafe(req.url ?? '/');
  if (!target) {
    res.writeHead(403).end('forbidden');
    return;
  }
  try {
    const info = await stat(target);
    if (!info.isFile()) {
      res.writeHead(404).end('not found');
      return;
    }
    const body = await readFile(target);
    res.writeHead(200, {
      'Content-Type': TYPES.get(extname(target).toLowerCase()) ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end('not found');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`spike server on http://${HOST}:${PORT}/spike/ruffle/index.html`);
  console.log(`CSP: ${CSP}`);
});