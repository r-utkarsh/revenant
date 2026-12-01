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

import React, { useEffect, useRef, useState } from 'react';

/** Whole sequence stays under the 1.6 s motion budget (design-system.md). */
export const SEQUENCE_MS = 1500;
const REDUCED_MOTION_MS = 300;

export interface ReanimateProps {
  filename?: string;
  status?: string;
  onDone?: () => void;
  /** Override the sequence length; mainly for tests. 0 disables auto-advance. */
  autoAdvanceMs?: number;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

export function Reanimate({
  filename = 'unknown',
  status = 'DECEASED',
  onDone,
  autoAdvanceMs,
}: ReanimateProps = {}): React.ReactElement {
  const [stamp, setStamp] = useState(status);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const finish = (): void => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDoneRef.current?.();
  };

  // The stamp turns from DECEASED to REVENANT, then the viewer opens on its own. Skip stays available.
  useEffect(() => {
    const total = autoAdvanceMs ?? (prefersReducedMotion() ? REDUCED_MOTION_MS : SEQUENCE_MS);
    if (total <= 0) return undefined;
    const flip = setTimeout(() => setStamp('REVENANT'), Math.round(total * 0.6));
    const done = setTimeout(finish, total);
    return () => {
      clearTimeout(flip);
      clearTimeout(done);
    };
    // Runs once per mount: the sequence must not restart when the parent re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section
      aria-label="Reanimate"
      className="flex w-full max-w-xl flex-col items-center gap-6 rounded-none border border-grave bg-surface p-8 text-center"
    >
      <p
        role="status"
        aria-live="polite"
        className="font-display text-6xl tracking-widest"
        style={{ color: stamp === 'REVENANT' ? 'var(--phosphor)' : 'var(--blood)' }}
      >
        {stamp}
      </p>
      <p className="font-mono text-xl text-bone">{filename}</p>
      <button
        type="button"
        onClick={finish}
        className="rounded-none border border-phosphor px-6 py-3 font-mono text-sm text-phosphor focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
      >
        Skip sequence
      </button>
    </section>
  );
}
