/**
 * @file        src/App.tsx
 * @purpose     App shell: stage machine stub — Onboarding until Begin, DropZone until a dead file is
 *              chosen, Autopsy until Resurrect, Reanimate until done, then Viewer stub.
 * @layer       ui (design tokens from CSS vars; no core imports)
 * @keyFunctions
 *   - App(): ReactElement
 * @invariants  No persistence, no network; stage transitions are local UI state only.
 * @security    No file bytes handled here; Autopsy renders sanitised display strings only.
 * @tests       src/App.test.tsx
 * @spec        blueprint §12 (B1 design system and shell, B2 reanimation/gallery/onboarding), .kiro/steering/design-system.md
 */

import React, { useState } from 'react';
import { ViewerLayout } from './ui/ViewerLayout/index.tsx';
import { Onboarding } from './ui/Onboarding/index.tsx';
import { DropZone } from './ui/DropZone/index.tsx';
import { Autopsy } from './ui/Autopsy/index.tsx';
import { Reanimate } from './ui/Reanimate/index.tsx';

type Stage = 'onboarding' | 'drop' | 'autopsy' | 'reanimate' | 'viewer';

export default function App(): React.ReactElement {
  const [stage, setStage] = useState<Stage>('onboarding');
  const [filename, setFilename] = useState<string>('unknown');

  const handleOnboardingDone = (): void => {
    setStage('drop');
  };

  const handleFiles = (files: File[]): void => {
    setFilename(files[0]?.name ?? 'unknown');
    setStage('autopsy');
  };

  const handleResurrect = (): void => {
    setStage('reanimate');
  };

  const handleReanimateDone = (): void => {
    setStage('viewer');
  };

  return (
    <ViewerLayout>
      {stage === 'onboarding' ? (
        <Onboarding onDone={handleOnboardingDone} />
      ) : stage === 'drop' ? (
        <DropZone onFiles={handleFiles} />
      ) : stage === 'autopsy' ? (
        <Autopsy
          filename={filename}
          sizeBytes={0}
          sha256=""
          formatId="unknown"
          confidence={0}
          evidence={[]}
          onResurrect={handleResurrect}
        />
      ) : stage === 'reanimate' ? (
        <Reanimate filename={filename} onDone={handleReanimateDone} />
      ) : (
        <ViewerStub filename={filename} />
      )}
    </ViewerLayout>
  );
}

function ViewerStub({ filename }: { filename: string }): React.ReactElement {
  return (
    <section className="flex w-full flex-col items-center gap-4 rounded-none border border-grave bg-surface p-8 text-center">
      <p className="font-display text-2xl text-bone">Viewer</p>
      <p className="font-mono text-sm text-grave">{filename}</p>
      <p className="font-mono text-xs text-grave">Handler View stub — format decoder not yet wired.</p>
    </section>
  );
}
