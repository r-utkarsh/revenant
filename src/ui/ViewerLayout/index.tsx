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
      <footer className="w-full px-6 py-4">
        <p className="font-mono text-xs text-grave">Files never leave the browser.</p>
      </footer>
    </div>
  );
}
