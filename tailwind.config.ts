import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        surface: 'var(--surface)',
        bone: 'var(--bone)',
        grave: 'var(--grave)',
        phosphor: 'var(--phosphor)',
        ember: 'var(--ember)',
        spectral: 'var(--spectral)',
        blood: 'var(--blood)',
      },
      fontFamily: {
        display: ['Cinzel', 'serif'],
        mono: ['IBM Plex Mono', 'monospace'],
      },
    },
  },
  plugins: [],
} satisfies Config;
