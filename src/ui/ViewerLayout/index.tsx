/**
 * @file        src/ui/ViewerLayout/index.tsx
 * @purpose     Crypt shell ViewerLayout: page chrome (product title + tagline header, content slot,
 *              footer) that isolates stage content from the surrounding shell.
 * @layer       ui (design tokens from CSS vars; no core imports)
 * @keyFunctions
 *   - ViewerLayout(props?: ViewerLayoutProps): ReactElement
 * @invariants  Renders title, children and a footer only; stages own their own aria-labels.
 * @security    Presentational; no file bytes, no user ids.
 * @tests       src/ui/ViewerLayout/index.test.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import React from 'react';

export interface ViewerLayoutProps {
  title?: string;
  children?: React.ReactNode;
}

export function ViewerLayout({ title = 'Revenant', children }: ViewerLayoutProps = {}): React.ReactElement {
  return (
    <div className="flex min-h-screen w-full flex-col bg-bg text-bone">
      <header className="flex w-full items-baseline justify-between gap-4 border-b border-grave px-6 py-4">
        <h1 className="font-display text-2xl text-bone">{title}</h1>
        <p className="font-mono text-sm text-grave">Drop a dead file. Watch it walk again.</p>
      </header>
      <div className="flex w-full flex-1 flex-col items-center justify-center px-6 py-8">
        {children}
      </div>
      <footer className="w-full border-t border-grave px-6 py-4 font-mono text-xs text-bone">
        <p>Files never leave the browser.</p>
        <details className="mt-1 max-w-3xl">
          <summary className="cursor-pointer text-spectral underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor">
            What this means
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Your file is read, decoded and exported inside this browser tab. It is never uploaded, and there are no accounts or analytics.</li>
            <li>The Morgue keeps only the name, size, SHA-256 hash and format of files you resurrect, in this browser&apos;s storage. Clear morgue deletes them.</li>
            <li>Flash movies play in a sandboxed frame that has no network access.</li>
            <li>
              One opt-in exception: if you tick the consent box and ask for an AI archaeologist note, the file&apos;s format and
              technical facts (not the file, its name or its hash) are sent to this site&apos;s /api/note. That metadata leaves your
              browser.
            </li>
          </ul>
        </details>
      </footer>
    </div>
  );
}
