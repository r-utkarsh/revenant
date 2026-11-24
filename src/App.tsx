/**
 * @file        src/App.tsx
 * @purpose     App shell: stage machine stub — DropZone until a dead file is chosen, then Autopsy.
 * @layer       ui (design tokens from CSS vars; no core imports)
 * @keyFunctions
 *   - App(): ReactElement
 * @invariants  No persistence, no network; stage transitions are local UI state only.
 * @security    No file bytes handled here; Autopsy renders sanitised display strings only.
 * @tests       src/App.test.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import React, { useState } from 'react';
import { DropZone } from './ui/DropZone/index.tsx';
import { Autopsy } from './ui/Autopsy/index.tsx';

type Stage = 'drop' | 'autopsy';

export default function App(): React.ReactElement {
  const [stage, setStage] = useState<Stage>('drop');
  const [filename, setFilename] = useState<string>('unknown');

  const handleFiles = (files: File[]): void => {
    setFilename(files[0]?.name ?? 'unknown');
    setStage('autopsy');
  };

  return (
    <main className="min-h-screen bg-bg text-bone">
      <div className="flex min-h-screen w-full flex-col items-center justify-center gap-8 px-6">
        {stage === 'drop' ? (
          <DropZone onFiles={handleFiles} />
        ) : (
          <Autopsy
            filename={filename}
            sizeBytes={0}
            sha256=""
            formatId="unknown"
            confidence={0}
            evidence={[]}
          />
        )}
      </div>
    </main>
  );
}
