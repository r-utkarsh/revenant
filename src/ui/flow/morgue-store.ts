/**
 * @file        src/ui/flow/morgue-store.ts
 * @purpose     Chooses the Morgue backend for the running app: IndexedDB when available, falling
 *              back to memory when storage is missing or blocked (private browsing, quota, policy).
 * @layer       ui/flow (wires core Morgue stores; no file bytes)
 * @keyFunctions
 *   - createMorgueStore(): MorgueStore
 *   - toMorgueEntry(intake, formatId): MorgueEntry
 * @invariants  Never throws to the UI: a failing IndexedDB call switches to memory for the session.
 * @security    Stores metadata only (name, size, sha256, formatId, timestamp); never bytes.
 * @tests       src/ui/flow/morgue-store.test.ts
 */

import { InMemoryMorgue, type MorgueEntry, type MorgueStore } from '../../core/morgue.ts';
import { IndexedDbMorgue } from '../../core/morgue-idb.ts';
import { sanitiseFilename, sanitiseString } from '../../core/sanitise.ts';

/** Wraps a persistent store; on its first failure, switches to an in-memory store. */
class FallbackMorgue implements MorgueStore {
  private active: MorgueStore;
  private readonly memory = new InMemoryMorgue();

  constructor(primary: MorgueStore | null) {
    this.active = primary ?? this.memory;
  }

  private async run<T>(op: (store: MorgueStore) => Promise<T>): Promise<T> {
    try {
      return await op(this.active);
    } catch {
      this.active = this.memory;
      return op(this.memory);
    }
  }

  add(entry: MorgueEntry): Promise<void> {
    return this.run((s) => s.add(entry));
  }

  list(): Promise<MorgueEntry[]> {
    return this.run((s) => s.list());
  }

  clear(): Promise<void> {
    return this.run((s) => s.clear());
  }
}

export function createMorgueStore(): MorgueStore {
  const hasIdb = typeof indexedDB !== 'undefined' && indexedDB !== null;
  return new FallbackMorgue(hasIdb ? new IndexedDbMorgue() : null);
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Builds the metadata-only record for a successful resurrection. */
export function toMorgueEntry(
  intake: { filename: string; sizeBytes: number; sha256: string },
  formatId: string,
): MorgueEntry {
  return {
    id: newId(),
    name: sanitiseFilename(intake.filename),
    size: intake.sizeBytes,
    sha256: intake.sha256,
    formatId: sanitiseString(formatId, 64),
    timestamp: Date.now(),
  };
}
