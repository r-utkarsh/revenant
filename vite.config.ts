import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react({
      // The decode worker imports every handler (and so its View). React Fast Refresh code touches
      // `window`, which does not exist in a worker, so in `npm run dev` it crashed the worker on load.
      // Handler files get plain JSX instead; editing them triggers a full page reload.
      exclude: [/\/node_modules\//, /\/src\/handlers\//],
    }),
  ],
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
