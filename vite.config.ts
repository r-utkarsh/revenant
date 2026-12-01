import { existsSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/**
 * Mirrors the vercel.json `/ruffle/(.*)` rule in `vite dev` and `vite preview`. The Flash sandbox
 * frame has an opaque origin ("null"), so its fetch of Ruffle's .wasm is cross-origin and needs
 * ACAO. Only the public, static `/ruffle/*` runtime gets these headers; nothing else does.
 * A missing `/ruffle/*` file answers 404 instead of the dev server's index.html fallback, so a
 * broken vendor copy fails loudly rather than as a "wasm is HTML" error.
 */
function ruffleAssetHeaders(): Plugin {
  const handler = (dir: string) => (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const raw = req.url ?? '';
    if (!raw.startsWith('/ruffle/')) return next();
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(raw, 'http://localhost').pathname);
    } catch {
      res.statusCode = 400;
      return res.end();
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const root = resolve(dir, 'ruffle');
    const file = resolve(dir, `.${pathname}`);
    const inside = file.startsWith(root + sep);
    if (!inside || !existsSync(file) || !statSync(file).isFile()) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.end('Not found');
    }
    return next();
  };
  const here = fileURLToPath(new URL('.', import.meta.url));
  return {
    name: 'revenant-ruffle-asset-headers',
    configureServer(server) {
      server.middlewares.use(handler(resolve(here, 'public')));
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler(resolve(here, 'dist')));
    },
  };
}

export default defineConfig({
  plugins: [
    ruffleAssetHeaders(),
    react({
      // The decode worker imports every handler (and so its View). React Fast Refresh code touches
      // `window`, which does not exist in a worker, so in `npm run dev` it crashed the worker on load.
      // Handler files get plain JSX instead; editing them triggers a full page reload.
      exclude: [/\/node_modules\//, /\/src\/handlers\//],
    }),
  ],
  // Gallery samples are self-made fixtures inlined into the bundle (src/ui/Gallery/samples.ts), so
  // opening one makes no network request (security contract rule 17).
  assetsInclude: ['**/*.swf', '**/*.slk', '**/*.mod', '**/*.ans', '**/*.pcx'],
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    coverage: {
      provider: 'v8',
    },
  },
});
