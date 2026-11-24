/**
 * @file        src/App.tsx
 * @purpose     App shell: stage machine stub — Onboarding until Begin, DropZone until a dead file is chosen, then Autopsy.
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

type Stage = 'onboarding' | 'drop' | 'autopsy';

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

  return (
    <ViewerLayout>
      {stage === 'onboarding' ? (
        <Onboarding onDone={handleOnboardingDone} />
      ) : stage === 'drop' ? (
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
    </ViewerLayout>
  );
}
