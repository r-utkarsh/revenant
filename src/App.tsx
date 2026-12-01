/**
 * @file        src/App.tsx
 * @purpose     App shell: Onboarding until Begin, DropZone until a file is chosen, real intake
 *              (probe + SHA-256 + identify) into Autopsy, Autopsy until Resurrect, Reanimate until
 *              done, then the viewer stage which decodes in the worker and renders the handler View.
 * @layer       ui (design tokens from CSS vars; core imports for intake, errors and decode worker)
 * @keyFunctions
 *   - App(props?: AppProps): ReactElement
 * @invariants  No persistence, no network; stage transitions are local UI state; bytes stay in memory;
 *              a new decode always transfers a copy so retries remain possible.
 * @security    File bytes are read once by intakeFile (64 MB cap + sanitised name); decode runs in the
 *              worker behind the validated message bridge; no HTML injection.
 * @tests       src/App.test.tsx
 * @spec        blueprint §12 (B1 design system and shell, B2 reanimation/gallery/onboarding), .kiro/steering/design-system.md
 */

import React, { useEffect, useRef, useState } from 'react';
import { ViewerLayout } from './ui/ViewerLayout/index.tsx';
import { Morgue } from './ui/Morgue/index.tsx';
import { createMorgueStore, toMorgueEntry } from './ui/flow/morgue-store.ts';
import type { MorgueEntry, MorgueStore } from './core/morgue.ts';
import { Onboarding } from './ui/Onboarding/index.tsx';
import { DropZone } from './ui/DropZone/index.tsx';
import { Autopsy } from './ui/Autopsy/index.tsx';
import { Reanimate } from './ui/Reanimate/index.tsx';
import { ViewerStage } from './ui/flow/ViewerStage.tsx';
import { intakeFile, type ChosenFormat, type Intake } from './ui/flow/intake.ts';
import { decodeInWorker } from './core/worker-client.ts';
import { RevenantError } from './core/types.ts';
import type { Decoded } from './core/types.ts';

type Stage = 'onboarding' | 'drop' | 'autopsy' | 'reanimate' | 'viewer';

export interface AppProps {
  /** Injectable decode function (defaults to the real worker client; tests pass a fake). */
  decode?: typeof decodeInWorker;
  /** Injectable Morgue backend (defaults to IndexedDB with an in-memory fallback). */
  morgue?: MorgueStore;
}

export default function App({ decode = decodeInWorker, morgue }: AppProps = {}): React.ReactElement {
  const [morgueStore] = useState<MorgueStore>(() => morgue ?? createMorgueStore());
  const [morgueEntries, setMorgueEntries] = useState<MorgueEntry[]>([]);
  const refreshMorgue = (): void => {
    morgueStore
      .list()
      .then((entries) => setMorgueEntries([...entries].sort((a, b) => b.timestamp - a.timestamp).slice(0, 50)))
      .catch(() => setMorgueEntries([]));
  };
  useEffect(refreshMorgue, [morgueStore]);
  const [stage, setStage] = useState<Stage>('onboarding');
  const [intake, setIntake] = useState<Intake | null>(null);
  const [chosen, setChosen] = useState<ChosenFormat | null>(null);
  const [intakeError, setIntakeError] = useState<string | null>(null);
  const [decoded, setDecoded] = useState<Decoded<unknown> | null>(null);
  const [decodeError, setDecodeError] = useState<{ code: string; message: string } | null>(null);
  const [progress, setProgress] = useState(0);
  const [note, setNote] = useState<string | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);
  const intakeTokenRef = useRef(0);

  const handleOnboardingDone = (): void => {
    setStage('drop');
  };

  const handleFiles = async (files: File[]): Promise<void> => {
    const file = files[0];
    if (!file) {
      return;
    }
    setIntakeError(null);
    // Two quick drops race; only the latest one may update state.
    const token = ++intakeTokenRef.current;
    try {
      const result = await intakeFile(file);
      if (token !== intakeTokenRef.current) return;
      setIntake(result);
      setChosen(result.chosen);
      setStage('autopsy');
    } catch (error) {
      if (token !== intakeTokenRef.current) return;
      const message =
        error instanceof RevenantError
          ? `${error.code}: ${error.message}`
          : 'That file could not be read. Try another one.';
      setIntakeError(message);
    }
  };

  const handleResurrect = (): void => {
    if (!chosen) {
      return;
    }
    setDecoded(null);
    setDecodeError(null);
    setProgress(0);
    setNote(undefined);
    setStage('reanimate');
  };

  const handleReanimateDone = async (): Promise<void> => {
    setStage('viewer');
    setDecoded(null);
    setDecodeError(null);
    setProgress(0);
    setNote(undefined);

    if (!intake || !chosen) {
      setDecodeError({ code: 'UNSUPPORTED', message: 'No decoder is available for this file.' });
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await decode({
        handlerId: chosen.handlerId,
        bytes: intake.bytes.slice(),
        filename: intake.filename,
        signal: controller.signal,
        onProgress: (fraction, progressNote) => {
          if (controller.signal.aborted) return;
          setProgress(fraction);
          setNote(progressNote);
        },
      });
      if (!controller.signal.aborted) {
        setDecoded(result.decoded);
        // Metadata only: name, size, hash and format. Never the bytes.
        morgueStore
          .add(toMorgueEntry(intake, chosen.formatId))
          .then(refreshMorgue)
          .catch(() => undefined);
      }
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      // Only RevenantError text is user-facing; other errors could carry internals (rule 4).
      const code = error instanceof RevenantError ? error.code : 'CORRUPT';
      const message = error instanceof RevenantError ? error.message : 'The file could not be decoded.';
      setDecodeError({ code, message });
    } finally {
      abortRef.current = null;
    }
  };

  const handleBackToAutopsy = (): void => {
    abortRef.current?.abort();
    abortRef.current = null;
    setDecoded(null);
    setDecodeError(null);
    setProgress(0);
    setNote(undefined);
    setStage('autopsy');
  };

  /** Back to the drop zone; drops the file bytes so they are not held for the whole session. */
  const handleExhumeAnother = (): void => {
    abortRef.current?.abort();
    abortRef.current = null;
    intakeTokenRef.current += 1;
    setIntake(null);
    setChosen(null);
    setIntakeError(null);
    setDecoded(null);
    setDecodeError(null);
    setProgress(0);
    setNote(undefined);
    setStage('drop');
  };

  const filename = intake?.filename ?? 'unknown';

  return (
    <ViewerLayout>
      {stage === 'onboarding' ? (
        <Onboarding onDone={handleOnboardingDone} />
      ) : stage === 'drop' ? (
        <div className="flex w-full flex-col items-center gap-4">
          <DropZone onFiles={(files) => void handleFiles(files)} />
          {intakeError !== null ? (
            <p role="alert" className="font-mono text-sm text-ember">
              {intakeError}
            </p>
          ) : null}
          <Morgue
            entries={morgueEntries}
            onClear={() => {
              morgueStore.clear().then(refreshMorgue).catch(() => undefined);
            }}
          />
        </div>
      ) : stage === 'autopsy' ? (
        <Autopsy
          filename={filename}
          sizeBytes={intake?.sizeBytes}
          sha256={intake?.sha256}
          formatId={chosen?.formatId ?? 'unknown'}
          confidence={chosen?.confidence ?? 0}
          evidence={chosen?.evidence ?? []}
          candidates={intake?.candidates ?? []}
          selectedFormatId={chosen?.formatId}
          onSelectCandidate={(candidate) =>
            setChosen({
              handlerId: candidate.handlerId,
              formatId: candidate.formatId,
              confidence: candidate.confidence,
              evidence: candidate.evidence,
            })
          }
          onResurrect={handleResurrect}
          canResurrect={chosen !== null}
        />
      ) : stage === 'reanimate' ? (
        <Reanimate filename={filename} onDone={() => void handleReanimateDone()} />
      ) : (
        <ViewerStage
          filename={filename}
          chosen={chosen}
          decoded={decoded}
          progress={progress}
          note={note}
          error={decodeError}
          onBack={handleBackToAutopsy}
          onExhumeAnother={handleExhumeAnother}
          sha256={intake?.sha256}
          sizeBytes={intake?.sizeBytes}
        />
      )}
    </ViewerLayout>
  );
}
