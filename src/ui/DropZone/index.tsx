/**
 * @file        src/ui/DropZone/index.tsx
 * @purpose     Crypt drop zone with its four states: idle, dragging over, reading (probe, hash,
 *              carbon-date) and rejected, each announced in text so nothing relies on colour or motion.
 * @layer       ui (design tokens from CSS vars)
 * @keyFunctions
 *   - DropZone(props?: DropZoneProps): ReactElement
 * @invariants  Only the first dropped file is used. The picker button is the keyboard path; the file
 *              input itself is not a tab stop.
 * @security    File bytes are never handled here (intake reads them); input is type=file only.
 * @tests       src/ui/DropZone/index.test.tsx
 * @spec        blueprint §12 (B1), DESIGN.md (02 Drop, 03 Dropzone states)
 */

import React, { useRef, useState } from 'react';
import { Mark, TombIcon, WarnIcon } from '../icons.tsx';

export type DropStatus = 'idle' | 'reading' | 'rejected';

/** Intake steps, in order. `readingStep` counts how many are finished. */
export const READING_STEPS = ['Probing head, tail and size', 'Hashing with SHA-256', 'Carbon-dating against every handler'];

export interface DropZoneProps {
  onFiles?: (files: File[]) => void;
  status?: DropStatus;
  /** Finished intake steps while reading (0 to READING_STEPS.length). */
  readingStep?: number;
  /** Plain-language reason shown when the file was refused. */
  rejectMessage?: string;
  /** Returns the zone to idle after a rejection. */
  onReset?: () => void;
}

export function DropZone({
  onFiles,
  status = 'idle',
  readingStep = 0,
  rejectMessage = 'That file could not be read. Try another one.',
  onReset,
}: DropZoneProps = {}): React.ReactElement {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const openPicker = (): void => {
    inputRef.current?.click();
  };

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? []);
    if (files.length > 0) onFiles?.(files);
    // Reset so choosing the same file again (for example after an error) fires onChange.
    event.target.value = '';
  };

  const handleDrop = (event: React.DragEvent<HTMLElement>): void => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0 && status !== 'reading') onFiles?.(files);
  };

  const state = status === 'idle' && dragging ? 'dragging' : status;
  const frame =
    state === 'dragging'
      ? 'border-2 border-solid border-phosphor shadow-[0_0_0_4px_rgb(124_255_178/0.18),inset_0_0_60px_rgb(124_255_178/0.08)]'
      : state === 'reading'
        ? 'border-2 border-solid border-grave'
        : state === 'rejected'
          ? 'border-2 border-solid border-blood'
          : 'border-2 border-dashed border-phosphor';
  const pct = Math.round((Math.min(readingStep, READING_STEPS.length) / READING_STEPS.length) * 100);

  return (
    <section
      aria-label="Drop a dead file"
      onDragOver={(event) => {
        event.preventDefault();
        if (status === 'idle') setDragging(true);
      }}
      onDragLeave={(event) => {
        // Moving over a child fires dragleave; only clear when the pointer leaves the zone.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={handleDrop}
      className={`flex min-h-[300px] flex-col items-center justify-center gap-[18px] bg-surface px-4 py-7 text-center md:p-10 ${frame}`}
    >
      {state === 'idle' ? (
        <>
          <TombIcon className="h-11 w-11 text-bone md:h-16 md:w-16" />
          <h1 className="disp text-[34px] leading-[1.05] md:text-[52px]">Drop the deceased here.</h1>
          <p className="text-[13px] text-ash md:text-sm">
            Any file from dead software. Up to 64 MB. It is read in memory and never uploaded.
          </p>
          <div className="flex w-full flex-wrap justify-center gap-3 md:w-auto">
            <button type="button" className="btn w-full md:w-auto" onClick={openPicker}>
              Choose a dead file
            </button>
            <span className="hidden self-center text-xs text-muted md:inline">or drag it here</span>
          </div>
        </>
      ) : null}

      {state === 'dragging' ? (
        <>
          <TombIcon size={48} className="text-phosphor" />
          <h1 className="disp text-[36px] text-phosphor">Release to examine.</h1>
          <p className="text-[13px] text-ash">One file at a time. The first one wins.</p>
        </>
      ) : null}

      {state === 'reading' ? (
        <>
          <p className="disp text-[30px]">Reading the remains…</p>
          <div
            className="meter w-4/5 max-w-[360px]"
            role="progressbar"
            aria-label="Intake progress"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i style={{ width: `${pct}%`, background: 'var(--spectral)' }} />
          </div>
          <ul className="flex flex-col gap-0.5 text-left text-[13px] text-ash">
            {READING_STEPS.map((step, index) => (
              <li key={step} className="flex gap-2">
                <Mark kind={index < readingStep ? 'ok' : index === readingStep ? 'next' : 'dash'} />
                {step}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {state === 'rejected' ? (
        <>
          <WarnIcon className="text-ember" />
          <p role="alert" className="max-w-[420px] text-[15px] text-ember">
            {rejectMessage}
          </p>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              onReset?.();
              openPicker();
            }}
          >
            Try another file
          </button>
        </>
      ) : null}

      <p role="status" aria-live="polite" className="sr-only">
        {state === 'reading' ? 'Status: reading file' : state === 'dragging' ? 'Release to examine the file' : ''}
      </p>
      <input
        ref={inputRef}
        type="file"
        aria-label="Choose a dead file"
        tabIndex={-1}
        className="sr-only"
        onChange={handleChange}
      />
    </section>
  );
}
