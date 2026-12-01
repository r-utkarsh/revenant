/**
 * @file        src/ui/flow/note-client.test.ts
 * @purpose     Archaeologist note client: static note, metadata-only payload, failure fallback.
 * @covers      src/ui/flow/note-client.ts
 */
import { describe, it, expect, vi } from 'vitest';
import { buildNoteRequest, requestNote, staticNote } from './note-client.ts';

const FORMAT = { id: 'swf', name: 'Flash movie', software: 'Macromedia / Adobe Flash', era: [1996, 2020] as [number, number], endOfLife: 'Adobe Flash Player end-of-life on 2020-12-31', extensions: ['swf'] };

describe('note client', () => {
  it('builds a static note from format metadata without the network', () => {
    const note = staticNote(FORMAT, 'partial');
    expect(note).toContain('Flash Player reached end-of-life on 2020-12-31');
    expect(note).toContain('losses list');
    expect(staticNote(FORMAT, 'full')).toContain('recovered everything');
    // Formats without a lore line fall back to name and software.
    expect(staticNote({ ...FORMAT, id: 'xyz', name: 'Mystery', software: 'Nobody' }, 'full')).toContain('Mystery, made with Nobody.');
  });

  it('sends only allow-listed facts, never names, hashes or unknown keys', () => {
    const body = buildNoteRequest('mod', 'full', { title: 'Hi\u202E', channels: 4, sha256: 'a'.repeat(64), filename: 'secret.mod', durationSeconds: Infinity });
    expect(body).toEqual({ formatId: 'mod', fidelity: 'full', facts: { title: 'Hi', channels: 4 } });
    expect(buildNoteRequest('exe', 'full', {})).toBeNull();
  });

  it('returns the cleaned note on success and null on any failure', async () => {
    const ok = vi.fn(async () => Response.json({ note: ' A note\u0007. ' })) as unknown as typeof fetch;
    expect(await requestNote({ formatId: 'pcx', fidelity: 'full', facts: {} }, ok)).toBe('A note.');
    for (const f of [
      async () => new Response('x', { status: 503 }),
      async () => Response.json({ note: 3 }),
      async () => {
        throw new TypeError('offline');
      },
    ]) {
      expect(await requestNote({ formatId: 'pcx', fidelity: 'full', facts: {} }, vi.fn(f) as unknown as typeof fetch)).toBeNull();
    }
  });

  it('posts to the same-origin endpoint only', async () => {
    const f = vi.fn(async () => Response.json({ note: 'n' })) as unknown as typeof fetch;
    await requestNote({ formatId: 'pcx', fidelity: 'full', facts: {} }, f);
    expect((f as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]![0]).toBe('/api/note');
  });
});
