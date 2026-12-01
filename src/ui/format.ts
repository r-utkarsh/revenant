/**
 * @file        src/ui/format.ts
 * @purpose     Display formatting shared by the crypt UI: exact byte counts, short SHA-256, relative
 *              times, short format tags and the accent colour each format family wears.
 * @layer       ui (pure functions, no DOM)
 * @tests       src/ui/format.test.ts
 */

/** "97 bytes", "4,737 bytes": exact, because the toe tag is a record, not an estimate. */
export function formatBytes(bytes: number): string {
  const n = Math.max(0, Math.floor(bytes));
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'byte' : 'bytes'}`;
}

/** "5df213b5…ee5a8e": enough of the hash to match by eye. */
export function shortSha(sha256: string | undefined): string {
  const clean = (sha256 ?? '').toLowerCase();
  if (clean.length <= 14) return clean;
  return `${clean.slice(0, 8)}…${clean.slice(-6)}`;
}

/** "Just now", "2 min ago", "1 h ago", "Yesterday", "3 days ago", then the date. */
export function relativeTime(timestamp: number, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(timestamp).toISOString().slice(0, 10);
}

const FORMAT_TAGS: Record<string, string> = {
  swf: 'Flash',
  dbf: 'DBF',
  slk: 'SYLK',
  mod: 'MOD',
  ansi: 'ANSI',
  pcx: 'PCX',
  tga: 'TGA',
};

/** Short uppercase-able tag for the Morgue list. Unknown ids are shown as written (already sanitised). */
export function formatTag(formatId: string): string {
  return FORMAT_TAGS[formatId] ?? formatId.slice(0, 8);
}

export type Accent = 'ember' | 'phosphor' | 'spectral' | 'neutral';

/** Flash wears ember, spreadsheets phosphor, music spectral; art and images stay neutral bone. */
export function formatAccent(formatId: string): Accent {
  if (formatId === 'swf') return 'ember';
  if (formatId === 'dbf' || formatId === 'slk') return 'phosphor';
  if (formatId === 'mod') return 'spectral';
  return 'neutral';
}

/** Text colour per accent, readable (>= 4.5:1) on --bg and --surface. */
export const ACCENT_TEXT: Record<Accent, string> = {
  ember: 'text-ember',
  phosphor: 'text-phosphor',
  spectral: 'text-spectral-soft',
  neutral: 'text-muted',
};

export const ACCENT_BORDER: Record<Accent, string> = {
  ember: 'border-ember',
  phosphor: 'border-phosphor',
  spectral: 'border-spectral',
  neutral: 'border-grave',
};
