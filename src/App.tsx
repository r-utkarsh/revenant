/**
 * @file        src/App.tsx
 * @purpose     App shell: Welcome until Begin; the drop zone with Gallery and recent Morgue; real intake
 *              (probe + SHA-256 + identify) into the Autopsy; Resurrect starts the decode in the worker
 *              while the reanimation plays; then the viewer stage renders the handler View.
 * @layer       ui (design tokens from CSS vars; core imports for intake, registry, errors and decode)
 * @keyFunctions
 *   - App(props?: AppProps): ReactElement
 * @invariants  No persistence beyond the metadata-only Morgue, no network; stage transitions are local UI
 *              state; bytes stay in memory; a decode always transfers a copy so retries remain possible.
 * @security    File bytes are read once by intakeFile (64 MB cap + sanitised name); decode runs in the
 *              worker behind the validated message bridge; no HTML injection.
 * @tests       src/App.test.tsx
 * @spec        blueprint §12 (B1 shell, B2 reanimation/gallery/onboarding), DESIGN.md
 */

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ViewerLayout, type ShellStage } from './ui/ViewerLayout/index.tsx';
import { Morgue, MorgueDrawer } from './ui/Morgue/index.tsx';
import { createMorgueStore, toMorgueEntry } from './ui/flow/morgue-store.ts';
import { createExhibitCounter, type ExhibitCounter } from './ui/flow/exhibit-counter.ts';
import { MORGUE_LIMIT, type MorgueEntry, type MorgueStore } from './core/morgue.ts';
import { Onboarding } from './ui/Onboarding/index.tsx';
import { DropZone, type DropStatus } from './ui/DropZone/index.tsx';
import { Gallery } from './ui/Gallery/index.tsx';
import { sampleFile } from './ui/Gallery/samples.ts';
import { Autopsy, type AutopsyCandidate, type FormatOption } from './ui/Autopsy/index.tsx';
import { Reanimate } from './ui/Reanimate/index.tsx';
import { ViewerStage } from './ui/flow/ViewerStage.tsx';
import { EmptyFileError, intakeFile, type ChosenFormat, type Intake } from './ui/flow/intake.ts';
import { decodeInWorker } from './core/worker-client.ts';
import { getAllHandlers, getHandler } from './core/registry.ts';
import { RevenantError } from './core/types.ts';
import type { Decoded } from './core/types.ts';

type Stage = ShellStage;

export interface AppProps {
  /** Injectable decode function (defaults to the real worker client; tests pass a fake). */
  decode?: typeof decodeInWorker;
  /** Injectable Morgue backend (defaults to IndexedDB with an in-memory fallback). */
  morgue?: MorgueStore;
  /** Reanimation length override, for tests. */
  reanimateMs?: number;
  /** Injectable exhibit numbering (defaults to a localStorage-backed counter). */
  exhibits?: ExhibitCounter;
}

const TOO_LARGE_MESSAGE = 'That file is larger than 64 MB. Revenant keeps everything in memory, so it stops there.';
const EMPTY_MESSAGE = 'That file is empty (0 bytes). There is nothing to identify or resurrect.';
const UNREADABLE_MESSAGE = 'That file could not be read. Try another one.';

function formatInfo(handlerId: string, formatId: string): FormatOption | undefined {
  const format = getHandler(handlerId)?.formats.find((f) => f.id === formatId);
  return format ? { handlerId, formatId, name: format.name, era: format.era, endOfLife: format.endOfLife } : undefined;
}

export default function App({ decode = decodeInWorker, morgue, reanimateMs, exhibits }: AppProps = {}): React.ReactElement {
  const [morgueStore] = useState<MorgueStore>(() => morgue ?? createMorgueStore());
  const [exhibitCounter] = useState<ExhibitCounter>(() => exhibits ?? createExhibitCounter());
  const [exhibit, setExhibit] = useState<number | undefined>(undefined);
  const [morgueEntries, setMorgueEntries] = useState<MorgueEntry[]>([]);
  const [morgueOpen, setMorgueOpen] = useState(false);
  const refreshMorgue = (): void => {
    morgueStore
      .list()
      .then((entries) => setMorgueEntries([...entries].sort((a, b) => b.timestamp - a.timestamp).slice(0, MORGUE_LIMIT)))
      .catch(() => setMorgueEntries([]));
  };
  useEffect(refreshMorgue, [morgueStore]);
  const clearMorgue = (): void => {
    morgueStore.clear().then(refreshMorgue).catch(() => undefined);
  };

  const [stage, setStage] = useState<Stage>('onboarding');

  // Each stage is a new screen. Without this, a phone keeps the scroll position of the screen before it
  // (Begin and the Gallery buttons sit far down their pages) and the next screen opens halfway down.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [stage]);
  const [intake, setIntake] = useState<Intake | null>(null);
  const [chosen, setChosen] = useState<ChosenFormat | null>(null);
  const [dropStatus, setDropStatus] = useState<DropStatus>('idle');
  const [readingStep, setReadingStep] = useState(0);
  const [rejectMessage, setRejectMessage] = useState(UNREADABLE_MESSAGE);
  const [decoded, setDecoded] = useState<Decoded<unknown> | null>(null);
  const [decodeError, setDecodeError] = useState<{ code: string; message: string } | null>(null);
  const [progress, setProgress] = useState(0);
  const [note, setNote] = useState<string | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);
  const intakeTokenRef = useRef(0);

  const formats = useMemo<FormatOption[]>(
    () =>
      getAllHandlers().flatMap((h) =>
        h.formats.map((f) => ({ handlerId: h.id, formatId: f.id, name: f.name, era: f.era, endOfLife: f.endOfLife })),
      ),
    [],
  );

  const resetDecode = (): void => {
    abortRef.current?.abort();
    abortRef.current = null;
    setDecoded(null);
    setDecodeError(null);
    setProgress(0);
    setNote(undefined);
  };

  const handleFiles = async (files: File[]): Promise<void> => {
    const file = files[0];
    if (!file) return;
    // Two quick drops race; only the latest one may update state.
    const token = ++intakeTokenRef.current;
    setDropStatus('reading');
    setReadingStep(0);
    try {
      const result = await intakeFile(file, (done) => {
        if (token === intakeTokenRef.current) setReadingStep(done);
      });
      if (token !== intakeTokenRef.current) return;
      setIntake(result);
      setChosen(result.chosen);
      setExhibit(exhibitCounter.next());
      setDropStatus('idle');
      setStage('autopsy');
    } catch (error) {
      if (token !== intakeTokenRef.current) return;
      setRejectMessage(
        error instanceof EmptyFileError
          ? EMPTY_MESSAGE
          : error instanceof RevenantError && error.code === 'TOO_LARGE'
            ? TOO_LARGE_MESSAGE
            : UNREADABLE_MESSAGE,
      );
      setDropStatus('rejected');
    }
  };

  /** Starts the decode in the worker; the reanimation plays meanwhile. */
  const startDecode = async (current: Intake, format: ChosenFormat): Promise<void> => {
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await decode({
        handlerId: format.handlerId,
        bytes: current.bytes.slice(),
        filename: current.filename,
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
          .add(toMorgueEntry(current, format.formatId))
          .then(refreshMorgue)
          .catch(() => undefined);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      // Only RevenantError text is user-facing; other errors could carry internals (rule 4).
      const code = error instanceof RevenantError ? error.code : 'CORRUPT';
      const message = error instanceof RevenantError ? error.message : 'The file could not be decoded.';
      setDecodeError({ code, message });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const handleResurrect = (): void => {
    if (!intake || !chosen) return;
    resetDecode();
    setStage('reanimate');
    void startDecode(intake, chosen);
  };

  const handleBackToAutopsy = (): void => {
    resetDecode();
    setStage('autopsy');
  };

  /** Back to the drop zone; drops the file bytes so they are not held for the whole session. */
  const handleExhumeAnother = (): void => {
    resetDecode();
    intakeTokenRef.current += 1;
    setIntake(null);
    setChosen(null);
    setDropStatus('idle');
    setStage('drop');
  };

  const filename = intake?.filename ?? 'unknown';
  const candidates: AutopsyCandidate[] = (intake?.candidates ?? []).map((c) => {
    const info = formatInfo(c.handlerId, c.formatId);
    return { ...c, formatName: info?.name, era: info?.era, endOfLife: info?.endOfLife };
  });
  const chosenName = chosen ? formatInfo(chosen.handlerId, chosen.formatId)?.name : undefined;
  const chosenIsCandidate = chosen ? candidates.some((c) => c.handlerId === chosen.handlerId && c.formatId === chosen.formatId) : false;
  const verdict = chosen
    ? `${chosenName ?? chosen.formatId} · ${chosenIsCandidate ? `${Math.round(chosen.confidence * 100)}%` : 'chosen by hand'}`
    : undefined;

  return (
    <ViewerLayout
      stage={stage}
      morgueCount={morgueEntries.length}
      onOpenMorgue={stage === 'onboarding' ? undefined : () => setMorgueOpen(true)}
    >
      {stage === 'onboarding' ? (
        <Onboarding onDone={() => setStage('drop')} />
      ) : stage === 'drop' ? (
        <main className="mx-auto flex w-full max-w-[1280px] flex-col gap-10 px-[18px] py-6 md:px-10 md:py-10">
          <DropZone
            onFiles={(files) => void handleFiles(files)}
            status={dropStatus}
            readingStep={readingStep}
            rejectMessage={rejectMessage}
            onReset={() => setDropStatus('idle')}
          />
          <div className="flex flex-wrap gap-10">
            <div className="min-w-0 flex-[999_1_640px]">
              <Gallery onExhume={(sample) => void handleFiles([sampleFile(sample)])} />
            </div>
            <div className="min-w-0 flex-[1_1_300px]">
              <Morgue entries={morgueEntries} onClear={clearMorgue} />
            </div>
          </div>
          <p className="text-xs text-phosphor md:hidden">Files never leave the browser.</p>
        </main>
      ) : stage === 'autopsy' ? (
        <Autopsy
          filename={filename}
          sizeBytes={intake?.sizeBytes}
          sha256={intake?.sha256}
          exhibit={exhibit}
          candidates={candidates}
          autoSelected={intake?.chosen !== null && intake?.chosen !== undefined}
          selected={chosen}
          onSelect={(candidate) =>
            setChosen({
              handlerId: candidate.handlerId,
              formatId: candidate.formatId,
              confidence: candidate.confidence,
              evidence: candidate.evidence,
            })
          }
          formats={formats}
          onResurrect={handleResurrect}
          onExhumeAnother={handleExhumeAnother}
        />
      ) : stage === 'reanimate' ? (
        <Reanimate
          filename={filename}
          sizeBytes={intake?.sizeBytes}
          verdict={verdict}
          autoAdvanceMs={reanimateMs}
          onDone={() => setStage('viewer')}
        />
      ) : (
        // The last 0.4 s of the reanimation: a scanline wipe reveals the viewer stage.
        <div className="rv-reveal flex flex-1 flex-col">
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
        </div>
      )}
      <MorgueDrawer open={morgueOpen} entries={morgueEntries} onClose={() => setMorgueOpen(false)} onClear={clearMorgue} />
    </ViewerLayout>
  );
}
