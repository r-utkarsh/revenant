/**
 * @file        src/core/morgue-idb.ts
 * @purpose     IndexedDB-backed MorgueStore adapter using native IndexedDB (no library).
 * @layer       shared (uses IndexedDB API; not imported by tests)
 * @keyFunctions
 *   - IndexedDbMorgue: MorgueStore implementation backed by IndexedDB
 * @invariants  Metadata only; invalid records silently dropped on read.
 * @security    Names re-sanitised on read via validateMorgueEntry.
 * @tests       Not directly tested (IndexedDB not available in jsdom); covered via morgue.ts contract.
 * @spec        §6, §9 (REQ-9)
 */

import type { MorgueEntry, MorgueStore } from './morgue.ts';
import { idsToPrune, MORGUE_LIMIT, validateMorgueEntry } from './morgue.ts';

const DB_NAME = 'revenant-morgue';
const STORE_NAME = 'entries';
const DB_VERSION = 1;

/**
 * IndexedDB-backed MorgueStore. Opens 'revenant-morgue' db with store 'entries'
 * (keyPath 'id'). add() puts, list() getAll() with validation, clear() clears.
 * Not imported by tests — only InMemoryMorgue is used there.
 */
export class IndexedDbMorgue implements MorgueStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  /** Opens lazily so a blocked or missing IndexedDB (private mode) fails on use, not at import. */
  private get db(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = this.openDb();
      this.dbPromise.catch(() => {
        this.dbPromise = null; // allow a later retry
      });
    }
    return this.dbPromise;
  }

  private openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async add(entry: MorgueEntry): Promise<void> {
    const db = await this.db;
    // Copy only the metadata fields: structural typing would let extra fields (bytes) through.
    const record: MorgueEntry = {
      id: entry.id,
      name: entry.name,
      size: entry.size,
      sha256: entry.sha256,
      formatId: entry.formatId,
      timestamp: entry.timestamp,
    };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      // Same transaction: the put and the prune commit together, so the store never exceeds the limit.
      const all = store.getAll();
      all.onsuccess = () => {
        for (const id of idsToPrune(all.result, record.id, MORGUE_LIMIT)) store.delete(id);
      };
      // Resolve on commit: quota errors surface as a transaction abort, not a request error.
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async list(): Promise<MorgueEntry[]> {
    const db = await this.db;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const r = store.getAll();
      r.onsuccess = () => {
        const valid: MorgueEntry[] = [];
        for (const obj of r.result) {
          const entry = validateMorgueEntry(obj);
          if (entry) valid.push(entry);
        }
        resolve(valid);
      };
      r.onerror = () => reject(r.error);
    });
  }

  async clear(): Promise<void> {
    const db = await this.db;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
}
