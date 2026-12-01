/**
 * @file        src/ui/ViewerLayout/index.tsx
 * @purpose     Crypt shell: the header bar (wordmark, step progress, Morgue button, privacy promise with
 *              its "What this means" explainer) above the stage content.
 * @layer       ui (design tokens from CSS vars; no core imports)
 * @keyFunctions
 *   - ViewerLayout(props?: ViewerLayoutProps): ReactElement
 * @invariants  Stages own their own landmarks and aria-labels. The privacy explainer is in-app text,
 *              never a link off the app, and it names the one opt-in exception (the AI note).
 * @security    Presentational; no file bytes, no user ids.
 * @tests       src/ui/ViewerLayout/index.test.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md, DESIGN.md
 */

import React, { useId, useState } from 'react';
import { BrandMark, LockIcon } from '../icons.tsx';

export type ShellStage = 'onboarding' | 'drop' | 'autopsy' | 'reanimate' | 'viewer';

const STEPS: { id: ShellStage; label: string }[] = [
  { id: 'onboarding', label: 'Welcome' },
  { id: 'drop', label: 'Drop' },
  { id: 'autopsy', label: 'Autopsy' },
  { id: 'reanimate', label: 'Reanimate' },
  { id: 'viewer', label: 'Viewer' },
];

export interface ViewerLayoutProps {
  title?: string;
  stage?: ShellStage;
  /** Number of Morgue entries; the header button shows it. */
  morgueCount?: number;
  /** Opens the Morgue drawer; without it the header shows no Morgue button. */
  onOpenMorgue?: () => void;
  children?: React.ReactNode;
}

export function ViewerLayout({
  title = 'Revenant',
  stage,
  morgueCount = 0,
  onOpenMorgue,
  children,
}: ViewerLayoutProps = {}): React.ReactElement {
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const panelId = useId();
  const current = STEPS.findIndex((s) => s.id === stage);

  return (
    <div className="flex min-h-screen w-full flex-col bg-bg text-bone">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-grave px-[18px] py-[14px] md:px-10 md:py-[18px]">
        <p className="disp flex items-center gap-3 text-[22px] tracking-[0.04em] text-bone md:text-[28px]">
          <BrandMark className="text-phosphor" />
          {title}
        </p>
        {current >= 0 ? (
          <ol aria-label="Progress" className="hidden flex-wrap gap-2 md:flex">
            {STEPS.map((step, index) => (
              <li
                key={step.id}
                aria-current={index === current ? 'step' : undefined}
                className={`border px-3 py-1.5 text-xs uppercase tracking-[0.08em] ${
                  index === current
                    ? 'border-phosphor text-phosphor'
                    : index < current
                      ? 'border-grave text-bone'
                      : 'border-grave text-muted'
                }`}
              >
                {step.label}
              </li>
            ))}
          </ol>
        ) : null}
        <div className="flex items-center gap-3 md:gap-5">
          <button
            type="button"
            aria-expanded={privacyOpen}
            aria-controls={panelId}
            onClick={() => setPrivacyOpen((open) => !open)}
            className="order-first flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 text-xs text-phosphor underline-offset-4 hover:underline md:order-last"
          >
            <LockIcon />
            {/* Phones show the lock alone; the name stays for screen readers. */}
            <span className="sr-only md:not-sr-only">Files never leave the browser</span>
          </button>
          {onOpenMorgue ? (
            <button type="button" className="btn btn-ghost btn-sm px-3.5 md:px-4" onClick={onOpenMorgue}>
              Morgue · {morgueCount}
            </button>
          ) : null}
        </div>
      </header>

      <section
        id={panelId}
        aria-label="What this means"
        hidden={!privacyOpen}
        className="border-b border-grave bg-surface px-[18px] py-5 md:px-10"
      >
        <div className="mx-auto flex max-w-[1200px] flex-col gap-3">
          <h2 className="disp text-2xl">What this means</h2>
          <ul className="flex max-w-[72ch] list-disc flex-col gap-1.5 pl-5 text-[13px] text-ash">
            <li>Your file is read, decoded and exported inside this browser tab. It is never uploaded, and there are no accounts or analytics.</li>
            <li>The Morgue keeps only the name, size, SHA-256 hash and format of files you resurrect, in this browser&apos;s storage. Clear the Morgue deletes them.</li>
            <li>Flash movies play in a sandboxed frame that has no network access.</li>
            <li>
              One opt-in exception: if you tick the consent box and ask for an AI archaeologist note, the file&apos;s format and
              technical facts (not the file, its name or its hash) are sent to this site&apos;s /api/note. That metadata leaves your
              browser.
            </li>
          </ul>
        </div>
      </section>

      <div className="flex w-full flex-1 flex-col">{children}</div>
    </div>
  );
}
