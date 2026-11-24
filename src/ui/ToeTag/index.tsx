/**
 * @file        src/ui/ToeTag/index.tsx
 * @purpose     Crypt shell ToeTag: file identity + status stamp (e.g. DECEASED before reanimation,
 *              REVENANT once the file is revived).
 * @layer       ui (design tokens from CSS vars; no core imports)
 * @keyFunctions
 *   - ToeTag(props?: ToeTagProps): ReactElement
 * @invariants  Presentational only; status defaults to DECEASED.
 * @security    No raw paths or user ids; filename is display-only here.
 * @tests       src/ui/ToeTag/index.test.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import React from 'react';

export interface ToeTagProps {
  filename?: string;
  formatId?: string;
  status?: string;
}

export function ToeTag({
  filename = 'unknown',
  formatId = 'unknown',
  status = 'DECEASED',
}: ToeTagProps = {}): React.ReactElement {
  return (
    <section
      aria-label="Toe tag"
      className="flex w-full flex-col items-center gap-3 rounded-none border border-grave bg-surface p-8 text-center"
    >
      <p
        className="font-display text-6xl tracking-widest"
        style={{ color: status === 'REVENANT' ? 'var(--phosphor)' : 'var(--blood)' }}
      >
        {status}
      </p>
      <p className="font-mono text-xl text-bone">{filename}</p>
      <p className="font-mono text-sm text-grave">{formatId}</p>
    </section>
  );
}
