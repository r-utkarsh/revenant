/**
 * @file        src/ui/flow/note-client.ts
 * @purpose     Archaeologist note: a deterministic museum-card note built locally from FormatInfo, plus
 *              the optional, user-initiated request to same-origin /api/note.
 * @layer       ui/flow (the only network call in the app; see security contract rule 17)
 * @keyFunctions
 *   - staticNote(format, fidelity): string
 *   - buildNoteRequest(formatId, fidelity, facts): NoteRequestBody | null
 *   - requestNote(body, fetchImpl?): Promise<string | null>
 * @invariants  Nothing is sent unless the user presses the button after the consent text. Sends
 *              metadata only (format id, fidelity, allow-listed numeric/short facts), never file bytes,
 *              filenames, hashes or losses. Any failure returns null and the static note stays.
 * @security    Allow-lists match api/note.ts (tested). Response text is cleaned and rendered as text.
 * @tests       src/ui/flow/note-client.test.ts, api/note.test.ts
 */
import type { Fidelity, FormatInfo } from '../../core/types.ts';
import { sanitiseString } from '../../core/sanitise.ts';

export const NOTE_FORMAT_IDS = ['ansi', 'pcx', 'tga', 'slk', 'dbf', 'mod', 'swf'] as const;
export const NOTE_FACT_KEYS = [
  'cols', 'rows', 'width', 'height', 'depth', 'bitsPerPixel', 'planes', 'encoding', 'origin',
  'cells', 'fields', 'records', 'title', 'channels', 'patterns', 'orders', 'durationSeconds',
  'sampleCount', 'signature', 'version', 'frameCount', 'frameRate', 'uncompressedLength',
] as const;

const NOTE_TIMEOUT_MS = 12_000;
const MAX_NOTE_CHARS = 600;

export interface NoteRequestBody {
  formatId: (typeof NOTE_FORMAT_IDS)[number];
  fidelity: Fidelity;
  facts: Partial<Record<(typeof NOTE_FACT_KEYS)[number], string | number>>;
}

/** One line of museum-card history per format; facts only, no claims about the file itself. */
const LORE: Record<string, string> = {
  swf: 'Flash Player reached end-of-life on 2020-12-31. The movie survived because the format is documented; the player is the part that died.',
  slk: 'SYLK was a plain-text swap format between spreadsheets. Readable by design, which is why it lives on.',
  dbf: 'dBASE files carry their own field list in the header, so the table can be rebuilt without the program that wrote it.',
  mod: 'Tracker authors used sample names as notice boards. Look at the sample names before you look at the notes.',
  ansi: 'BBS screens were drawn at modem speed, one escape sequence at a time.',
  pcx: 'PCX and TGA were the pixel formats of DOS-era paint programs and games. Simple run-length coding, and a palette that travelled with the picture.',
  tga: 'PCX and TGA were the pixel formats of DOS-era paint programs and games. Raw or run-length pixels behind a small header, with an optional colour map.',
};

/** A local note that never needs the network. */
export function staticNote(format: FormatInfo, fidelity: Fidelity): string {
  const parts = [LORE[format.id] ?? `${format.name}, made with ${format.software}.`];
  if (!LORE[format.id] && format.endOfLife) parts.push(`${format.endOfLife}.`);
  parts.push(
    fidelity === 'full'
      ? 'Revenant recovered everything it reads from this file.'
      : 'Revenant recovered part of this file; the losses list says what is missing.',
  );
  return parts.join(' ');
}

/** Builds the metadata-only body, or null when the format is not on the allow-list. */
export function buildNoteRequest(
  formatId: string,
  fidelity: Fidelity,
  facts: Record<string, string | number>,
): NoteRequestBody | null {
  if (!(NOTE_FORMAT_IDS as readonly string[]).includes(formatId)) return null;
  const allowed: NoteRequestBody['facts'] = {};
  for (const key of NOTE_FACT_KEYS) {
    const value = facts[key];
    if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e12) allowed[key] = value;
    else if (typeof value === 'string') allowed[key] = sanitiseString(value, 64);
  }
  return { formatId: formatId as NoteRequestBody['formatId'], fidelity, facts: allowed };
}

/** POSTs to same-origin /api/note. Returns the cleaned note, or null on any failure. */
export async function requestNote(body: NoteRequestBody, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetchImpl('/api/note', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(NOTE_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { note?: unknown };
    if (typeof data.note !== 'string') return null;
    const note = sanitiseString(data.note.replace(/\s+/g, ' ').trim(), MAX_NOTE_CHARS);
    return note.length > 0 ? note : null;
  } catch {
    return null;
  }
}
