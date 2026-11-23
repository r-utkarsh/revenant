/**
 * @file        src/core/morgue.ts
 * @purpose     Morgue storage: metadata-only IndexedDB wrapper with hand-written validation (no zod).
 * @layer       shared (pure: no I/O, no clock, no randomness)
 * @keyFunctions
 *   - validateMorgueEntry(obj): MorgueEntry
 *   - InMemoryMorgue: MorgueStore implementation for tests
 * @invariants  Entries store metadata only (id, name, size, sha256, formatId, timestamp); never file bytes.
 * @security    Names are re-sanitised on read; invalid records are silently dropped.
 * @tests       src/core/morgue.test.ts
 * @spec        §6, §9 (REQ-9)
 */

import { sanitiseFilename } from './sanitise.ts';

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

const SHA256_RE = /^[0-9a-f]{64}$/;

/**
 * Validates a MorgueEntry read from storage. Invalid records are rejected
 * by returning null (caller silently drops them).
 */
export function validateMorgueEntry(obj: unknown): MorgueEntry | null {
  if (!isPlainObject(obj)) return null;

  const id = obj.id;
  const name = obj.name;
  const size = obj.size;
  const sha256 = obj.sha256;
  const formatId = obj.formatId;
  const timestamp = obj.timestamp;

  if (typeof id !== 'string' || id.length === 0) return null;
  if (typeof name !== 'string' || name.length === 0) return null;
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) return null;
  if (typeof sha256 !== 'string' || !SHA256_RE.test(sha256)) return null;
  if (typeof formatId !== 'string' || formatId.length === 0) return null;
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) return null;

  return {
    id,
    name: sanitiseFilename(name), // defence in depth: re-sanitise on read
    size,
    sha256,
    formatId,
    timestamp,
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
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
  }

  async list(): Promise<MorgueEntry[]> {
    return this.entries.map((e) => ({ ...e }));
  }

  async clear(): Promise<void> {
    this.entries = [];
  }
}
