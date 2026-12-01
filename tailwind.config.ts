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
        ash: 'var(--ash)',
        muted: 'var(--muted)',
        ghost: 'var(--ghost)',
        track: 'var(--track)',
        'tag-ink': 'var(--tag-ink)',
        embalm: 'var(--embalm)',
        'spectral-soft': 'var(--spectral-soft)',
        'lotus-soft': 'var(--lotus-soft)',
        'lotus-rule': 'var(--lotus-rule)',
        checker: 'var(--checker)',
        lightning: 'var(--lightning)',
      },
      fontFamily: {
        display: ['"IM Fell English"', 'Georgia', 'serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
        term: ['VT323', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
} satisfies Config;
