/**
 * @file        src/core/morgue.ts
 * @purpose     Morgue storage: metadata-only IndexedDB wrapper with hand-written validation (no zod).
 * @layer       shared (pure: no I/O, no clock, no randomness)
 * @keyFunctions
 *   - validateMorgueEntry(obj): MorgueEntry
 *   - InMemoryMorgue: MorgueStore implementation for tests
 * @invariants  Entries store metadata only (id, name, size, sha256, formatId, timestamp); never file bytes.
 *              At most MORGUE_LIMIT (50) entries are kept: add() prunes the oldest.
 * @security    Names are re-sanitised on read; invalid records are silently dropped.
 * @tests       src/core/morgue.test.ts
 * @spec        §6, §9 (REQ-9)
 */

import * as z from 'zod/mini';
import { sanitiseFilename, sanitiseString } from './sanitise.ts';

export interface MorgueEntry {
  id: string;          // crypto.randomUUID()
  name: string;        // sanitised filename
  size: number;
  sha256: string;      // 64-char lowercase hex
  formatId: string;
  timestamp: number;   // Date.now()
}

export interface MorgueStore {
  add(entry: MorgueEntry): Promise<void>;
  list(): Promise<MorgueEntry[]>;
  clear(): Promise<void>;
}

/**
 * zod schema for records read back from IndexedDB (security contract rule 9). Unknown keys (for
 * example bytes in a tampered record) are stripped, so they never reach the UI.
 */
const MorgueRecordSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(128)),
  name: z.string().check(z.minLength(1), z.maxLength(1024)),
  size: z.number().check(z.gte(0), z.lte(Number.MAX_SAFE_INTEGER)),
  sha256: z.string().check(z.regex(/^[0-9a-f]{64}$/)),
  formatId: z.string().check(z.minLength(1), z.maxLength(64)),
  timestamp: z.number().check(z.gt(0), z.lte(Number.MAX_SAFE_INTEGER)),
});

/**
 * Validates a MorgueEntry read from storage. Invalid records are rejected
 * by returning null (caller silently drops them).
 */
export function validateMorgueEntry(obj: unknown): MorgueEntry | null {
  const parsed = MorgueRecordSchema.safeParse(obj);
  if (!parsed.success) return null;
  const entry = parsed.data;
  return {
    id: entry.id,
    name: sanitiseFilename(entry.name), // defence in depth: re-sanitise on read
    size: entry.size,
    sha256: entry.sha256,
    formatId: sanitiseString(entry.formatId, 64),
    timestamp: entry.timestamp,
  };
}

/** The Morgue keeps only this many entries; add() deletes the oldest beyond it. */
export const MORGUE_LIMIT = 50;

/**
 * Ids to delete so at most `limit` entries remain: newest first by timestamp, the just-added id always
 * kept, invalid records (no usable id or timestamp) always dropped. Pure; used by every store.
 */
export function idsToPrune(records: readonly unknown[], keepId: string, limit = MORGUE_LIMIT): (string | number)[] {
  const valid: { id: string; timestamp: number }[] = [];
  const invalid: (string | number)[] = [];
  for (const record of records) {
    const entry = validateMorgueEntry(record);
    if (entry) valid.push(entry);
    else if (record !== null && typeof record === 'object') {
      const id = (record as { id?: unknown }).id;
      if (typeof id === 'string' || typeof id === 'number') invalid.push(id);
    }
  }
  valid.sort((a, b) => Number(b.id === keepId) - Number(a.id === keepId) || b.timestamp - a.timestamp);
  return [...invalid, ...valid.slice(Math.max(0, limit)).map((e) => e.id)];
}

/** In-memory MorgueStore implementation. Used in tests; no IndexedDB needed. */
export class InMemoryMorgue implements MorgueStore {
  private entries: MorgueEntry[] = [];

  async add(entry: MorgueEntry): Promise<void> {
    const idx = this.entries.findIndex((e) => e.id === entry.id);
    if (idx >= 0) {
      this.entries[idx] = { ...entry };
    } else {
      this.entries.push({ ...entry });
    }
    const drop = new Set(idsToPrune(this.entries, entry.id));
    if (drop.size > 0) this.entries = this.entries.filter((e) => !drop.has(e.id));
  }

  async list(): Promise<MorgueEntry[]> {
    return this.entries.map((e) => ({ ...e }));
  }

  async clear(): Promise<void> {
    this.entries = [];
  }
}
