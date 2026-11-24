/**
 * @file        src/ui/Reanimate/index.tsx
 * @purpose     Crypt shell Reanimate: status stamp + completion callback for the reanimation sequence.
 * @layer       ui (design tokens from CSS vars; no core imports)
 * @keyFunctions
 *   - Reanimate(props?: ReanimateProps): ReactElement
 * @invariants  Status defaults to DECEASED; sequence timing lives in the B2 animation slice.
 * @security    Presentational; no file bytes.
 * @tests       src/ui/Reanimate/index.test.tsx
 * @spec        blueprint §12 (B2 reanimation, gallery, onboarding), .kiro/steering/design-system.md
 */

import React from 'react';

export interface ReanimateProps {
  filename?: string;
  status?: string;
  onDone?: () => void;
}

export function Reanimate({
  filename = 'unknown',
  status = 'DECEASED',
  onDone,
}: ReanimateProps = {}): React.ReactElement {
  return (
    <section
      aria-label="Reanimate"
      className="flex w-full max-w-xl flex-col items-center gap-6 rounded-none border border-grave bg-surface p-8 text-center"
    >
      <p
        className="font-display text-6xl tracking-widest"
        style={{ color: status === 'REVENANT' ? 'var(--phosphor)' : 'var(--blood)' }}
      >
        {status}
      </p>
      <p className="font-mono text-xl text-bone">{filename}</p>
      <button
        type="button"
        onClick={() => onDone?.()}
        className="rounded-none border border-phosphor px-6 py-3 font-mono text-sm text-phosphor focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
      >
        Skip sequence
      </button>
    </section>
  );
}
