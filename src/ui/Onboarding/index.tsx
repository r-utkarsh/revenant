/**
 * @file        src/ui/Onboarding/index.tsx
 * @purpose     Crypt shell Onboarding: three spoiler-free reanimation beats (the bits survived, drop a
 *              dead file, runs in your browser) with forward/back navigation and completion.
 * @layer       ui (design tokens from CSS vars; no core imports)
 * @keyFunctions
 *   - Onboarding(props?: OnboardingProps): ReactElement
 * @invariants  Beats are display copy only; completion fires onDone once from the last beat.
 * @security    No file bytes, no personal data; copy is static product text.
 * @tests       src/ui/Onboarding/index.test.tsx
 * @spec        blueprint §12 (B2 reanimation, gallery, onboarding), .kiro/steering/design-system.md
 */

import React, { useState } from 'react';

export interface OnboardingBeat {
  id: string;
  title: string;
  body: string;
}

export interface OnboardingProps {
  steps?: OnboardingBeat[];
  onDone?: () => void;
}

const DEFAULT_BEATS: OnboardingBeat[] = [
  { id: 'bits', title: 'The bits survived.', body: 'The software that opened your files is dead. The bits are still alive.' },
  { id: 'drop', title: 'Drop a dead file.', body: 'Watch it walk again. Identify, resurrect and embalm dead formats, right here.' },
  { id: 'browser', title: 'Runs in your browser.', body: 'No uploads, no servers, no accounts. The dead file never leaves your machine.' },
];

export function Onboarding({ steps = DEFAULT_BEATS, onDone }: OnboardingProps = {}): React.ReactElement {
  const [index, setIndex] = useState(0);
  const count = steps.length;
  const safeIndex = Math.min(Math.max(index, 0), Math.max(count - 1, 0));
  const step = steps[safeIndex] ?? steps[0];
  const isLast = safeIndex >= count - 1;

  const goNext = (): void => {
    if (isLast) {
      onDone?.();
      return;
    }
    setIndex(safeIndex + 1);
  };

  const goBack = (): void => {
    setIndex(Math.max(safeIndex - 1, 0));
  };

  return (
    <section
      aria-label="Onboarding"
      className="flex w-full max-w-xl flex-col gap-6 rounded-none border border-grave bg-surface p-8 text-center"
    >
      <h2 className="font-display text-3xl text-bone">{step.title}</h2>
      <p className="font-mono text-base text-bone">{step.body}</p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={goBack}
          disabled={safeIndex === 0}
          className="rounded-none border border-grave px-6 py-3 font-mono text-sm text-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor disabled:cursor-not-allowed disabled:opacity-40"
        >
          Back
        </button>
        <button
          type="button"
          onClick={goNext}
          className="rounded-none border border-phosphor px-6 py-3 font-mono text-sm text-phosphor focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
        >
          {isLast ? 'Begin' : 'Next'}
        </button>
      </div>
    </section>
  );
}
