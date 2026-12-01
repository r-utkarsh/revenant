/**
 * @file        src/ui/Morgue/index.tsx
 * @purpose     Crypt shell Morgue: metadata-only history drawer listing exhumed dead files and
 *              the Clear action. Never shows or stores file bytes.
 * @layer       ui (design tokens from CSS vars; types from core Morgue contract)
 * @keyFunctions
 *   - Morgue(props?: MorgueProps): ReactElement
 * @invariants  Renders metadata only (name, size, sha256, formatId, timestamp); Clear calls onClear.
 * @security    No file bytes, no user ids; entries are display-only metadata.
 * @tests       src/ui/Morgue/index.test.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import React from 'react';
import type { MorgueEntry } from '../../core/morgue.ts';

export interface MorgueProps {
  entries?: MorgueEntry[];
  onClear?: () => void;
}

export function Morgue({ entries = [], onClear }: MorgueProps = {}): React.ReactElement {
  return (
    <section
      aria-label="Morgue"
      className="flex w-full max-w-xl flex-col gap-4 rounded-none border border-grave bg-surface p-6"
    >
      <h2 className="font-display text-2xl text-bone">Morgue</h2>
      {entries.length === 0 ? (
        <p className="font-mono text-sm text-grave">No dead files exhumed yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {entries.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-1 border-b border-grave pb-2">
              <p className="font-mono text-bone">{entry.name}</p>
              <p className="font-mono text-sm text-grave">
                {entry.formatId} · {entry.size} B · sha {entry.sha256.slice(0, 8)}
              </p>
            </li>
          ))}
        </ul>
      )}
      {entries.length > 0 ? (
        <button
          type="button"
          onClick={() => onClear?.()}
          className="rounded-none border border-blood px-6 py-3 font-mono text-sm text-blood focus-visible:outline focus-visible:outline-2 focus-visible:outline-blood"
        >
          Clear morgue
        </button>
      ) : null}
    </section>
  );
}
