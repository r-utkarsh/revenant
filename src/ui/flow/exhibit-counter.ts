/**
 * @file        src/ui/flow/exhibit-counter.ts
 * @purpose     Toe tag exhibit numbers: one per accepted intake on this device, strictly increasing.
 *              Independent of the Morgue, so Clear and the 50-entry limit never make a number repeat.
 * @layer       ui/flow (localStorage only; no network)
 * @keyFunctions
 *   - createExhibitCounter(storage?): ExhibitCounter
 * @invariants  next() never returns a number it returned before on the same storage; a missing,
 *              blocked or tampered value falls back to memory (numbers stay increasing for the session).
 * @security    Stores one integer under EXHIBIT_KEY; no file metadata. The stored string is validated
 *              (digits only, bounded) before use.
 * @tests       src/ui/flow/exhibit-counter.test.ts
 */

export const EXHIBIT_KEY = 'revenant-exhibit';
const MAX_EXHIBIT = 999_999_999;

export interface ExhibitCounter {
  /** Reserves and returns the next exhibit number (1, 2, 3, …). */
  next(): number;
}

type CounterStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): CounterStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // access itself can throw when storage is blocked by policy
  }
}

function readStored(storage: CounterStorage | null): number {
  try {
    const raw = storage?.getItem(EXHIBIT_KEY) ?? null;
    return raw !== null && /^\d{1,9}$/.test(raw) ? Number(raw) : 0;
  } catch {
    return 0;
  }
}

export function createExhibitCounter(storage: CounterStorage | null = defaultStorage()): ExhibitCounter {
  let last = 0;
  return {
    next(): number {
      // Re-read each time so two tabs on the same device do not hand out the same number twice in a row.
      last = Math.min(MAX_EXHIBIT, Math.max(last, readStored(storage)) + 1);
      try {
        storage?.setItem(EXHIBIT_KEY, String(last));
      } catch {
        // Quota or policy: keep counting in memory for this session.
      }
      return last;
    },
  };
}
