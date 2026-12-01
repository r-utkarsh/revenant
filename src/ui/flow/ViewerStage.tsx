/**
 * @file        src/ui/flow/ViewerStage.tsx
 * @purpose     Viewer stage: decode progress, generic decode-error panel with a back action, the
 *              resolved handler View with preservation facts/losses, export buttons, and a preservation
 *              report download once a payload exists.
 * @layer       ui/flow (React DOM only; handlers supply the format-specific View)
 * @keyFunctions
 *   - ViewerStage(props: ViewerStageProps): ReactElement
 * @invariants  Handler lookup is by chosen.handlerId only; unknown handlers degrade to a generic
 *              UNSUPPORTED panel instead of throwing; exports/downloads use Blob URLs revoked after click.
 * @security    Error copy is fixed/generic; payload rendering delegated to handler Views; report contains
 *              metadata only (no file bytes); download filenames sanitised by core report helpers.
 * @tests       src/ui/flow/ViewerStage.test.tsx
 * @spec        blueprint §12 (B1 shell wiring, E1 Embalm panel), .kiro/steering/handler-contract.md
 */

import React, { useState } from 'react';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import { RevenantError } from '../../core/types.ts';
import { getHandler } from '../../core/registry.ts';
import { buildReport, downloadReportJson } from '../../core/report.ts';
import { sha256Hex } from '../../core/hash.ts';
import { sanitiseFilename } from '../../core/sanitise.ts';
import { buildNoteRequest, requestNote, staticNote } from './note-client.ts';
import '../../handlers/index.ts';
import type { ChosenFormat } from './intake.ts';

export interface ViewerStageProps {
  filename: string;
  chosen: ChosenFormat | null;
  decoded: Decoded<unknown> | null;
  progress: number;
  note?: string;
  error: { code: string; message: string } | null;
  /** Returns to the Autopsy for the same file (pick another format). */
  onBack?: () => void;
  /** Returns to the drop zone for a new file. Falls back to onBack when absent. */
  onExhumeAnother?: () => void;
  /** Optional intake metadata for the preservation report. */
  sha256?: string;
  sizeBytes?: number;
}

function ErrorPanel({
  code,
  message,
  onBack,
}: {
  code: string;
  message: string;
  onBack?: () => void;
}): React.ReactElement {
  return (
    <section
      aria-label="Decode failed"
      className="flex w-full max-w-xl flex-col items-center gap-4 rounded-none border border-blood bg-surface p-8 text-center"
    >
      <p className="font-display text-2xl text-ember">Decode failed</p>
      <p role="alert" className="font-mono text-sm text-bone">
        {code}: {message}
      </p>
      <button
        type="button"
        onClick={() => onBack?.()}
        className="rounded-none border border-phosphor px-6 py-3 font-mono text-sm text-phosphor focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
      >
        Back to autopsy
      </button>
    </section>
  );
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Revoking synchronously can cancel the download in some browsers; give it a moment.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Only RevenantError messages are written for users; anything else gets fixed copy (rule 4). */
function userMessage(error: unknown, fallback: string): string {
  return error instanceof RevenantError ? `${error.code}: ${error.message}` : fallback;
}

/** Resolves the chosen handler and renders its View; unknown handlers show a generic error. */
export function ViewerStage({
  filename,
  chosen,
  decoded,
  progress,
  note,
  error,
  onBack,
  onExhumeAnother,
  sha256,
  sizeBytes,
}: ViewerStageProps): React.ReactElement {
  const handler = chosen ? getHandler(chosen.handlerId) : undefined;
  const format: FormatInfo | undefined = handler?.formats.find((f) => f.id === chosen?.formatId);
  const [exporting, setExporting] = useState<string | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [embalmError, setEmbalmError] = useState<string | null>(null);
  const [noteConsent, setNoteConsent] = useState(false);
  const [aiNote, setAiNote] = useState<{ state: 'idle' | 'busy' | 'done' | 'failed'; text?: string }>({ state: 'idle' });

  if (error !== null) {
    return <ErrorPanel code={error.code} message={error.message} onBack={onBack} />;
  }

  if (chosen === null || handler === undefined || format === undefined) {
    return (
      <ErrorPanel
        code="UNSUPPORTED"
        message="No decoder is registered for this format."
        onBack={onBack}
      />
    );
  }

  if (decoded === null) {
    const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
    return (
      <section
        aria-label="Decoding"
        className="flex w-full max-w-xl flex-col items-center gap-4 rounded-none border border-grave bg-surface p-8 text-center"
      >
        <p role="status" aria-live="polite" className="font-display text-2xl text-bone">
          Reanimating…
        </p>
        <p className="font-mono text-sm text-grave">{filename}</p>
        <div
          className="h-2 w-full bg-grave"
          role="meter"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Decode progress"
        >
          <div className="h-full bg-phosphor" style={{ width: `${pct}%` }} />
        </div>
        <p className="font-mono text-sm text-bone">{pct}%</p>
        {note !== undefined && note.length > 0 ? (
          <p className="font-mono text-xs text-grave">{note}</p>
        ) : null}
      </section>
    );
  }

  const View = handler.View;
  const facts = Object.entries(decoded.facts);

  const runExport = async (exportId: string): Promise<void> => {
    const exporter = handler.exporters.find((e) => e.id === exportId);
    if (!exporter || exporting) return;
    setExporting(exportId);
    setEmbalmError(null);
    try {
      const blob = await exporter.run(decoded as never);
      const base = sanitiseFilename(filename.replace(/\.[^.]+$/, '')).slice(0, 200) || 'revenant-export';
      downloadBlob(blob, `${base}.${exporter.extension}`);
    } catch (err) {
      setEmbalmError(userMessage(err, `${exporter.label} export failed.`));
    } finally {
      setExporting(null);
    }
  };

  const blobToBytes = async (blob: Blob): Promise<Uint8Array> => {
    if (typeof blob.arrayBuffer === 'function') {
      return new Uint8Array(await blob.arrayBuffer());
    }
    return new Promise<Uint8Array>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
  };

  const runReport = async (): Promise<void> => {
    if (reportBusy) return;
    if (!sha256) {
      setEmbalmError('The file hash is missing, so a preservation report cannot be built.');
      return;
    }
    setReportBusy(true);
    setEmbalmError(null);
    try {
      const exports = [] as { label: string; mime: string; sha256: string }[];
      for (const exporter of handler.exporters) {
        const blob = await exporter.run(decoded as never);
        const buf = await blobToBytes(blob);
        exports.push({ label: exporter.label, mime: exporter.mime, sha256: await sha256Hex(buf) });
      }
      const report = buildReport({
        filename,
        size: sizeBytes ?? 0,
        sha256,
        formatId: chosen.formatId,
        confidence: chosen.confidence,
        evidence: chosen.evidence,
        handlerId: chosen.handlerId,
        libraries: [],
        fidelity: decoded.fidelity,
        losses: decoded.losses,
        facts: decoded.facts,
        exports,
      });
      downloadReportJson(report);
    } catch (err) {
      setEmbalmError(userMessage(err, 'The preservation report could not be built.'));
    } finally {
      setReportBusy(false);
    }
  };

  const askForNote = async (): Promise<void> => {
    if (!noteConsent || aiNote.state === 'busy') return;
    const body = buildNoteRequest(chosen.formatId, decoded.fidelity, decoded.facts);
    if (!body) {
      setAiNote({ state: 'failed' });
      return;
    }
    setAiNote({ state: 'busy' });
    const text = await requestNote(body);
    setAiNote(text ? { state: 'done', text } : { state: 'failed' });
  };

  return (
    <section
      aria-label="Revenant viewer"
      className="flex w-full max-w-4xl flex-col gap-6 rounded-none border border-grave bg-surface p-6"
    >
      <header className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <p className="font-mono text-sm text-grave">{filename}</p>
          <h2 className="font-display text-2xl text-bone">{format.name}</h2>
          <p className="font-mono text-sm text-grave">{format.software}</p>
        </div>
        <div className="flex gap-2 self-start">
          {onBack && onExhumeAnother ? (
            <button
              type="button"
              onClick={onBack}
              className="rounded-none border border-grave px-4 py-2 font-mono text-xs text-bone hover:border-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
            >
              Choose another format
            </button>
          ) : null}
          {(onExhumeAnother ?? onBack) ? (
            <button
              type="button"
              onClick={onExhumeAnother ?? onBack}
              className="rounded-none border border-grave px-4 py-2 font-mono text-xs text-bone hover:border-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
            >
              Exhume another
            </button>
          ) : null}
        </div>
      </header>

      <View decoded={decoded} format={format} />

      {facts.length > 0 ? (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm">
          {facts.map(([key, value], index) => (
            <React.Fragment key={`${index}:${key}`}>
              <dt className="text-grave">{key}</dt>
              <dd className="text-bone">{String(value)}</dd>
            </React.Fragment>
          ))}
        </dl>
      ) : null}

      <div className="flex flex-col gap-1">
        <p className="font-mono text-sm text-bone">Fidelity: {decoded.fidelity}</p>
        {decoded.losses.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {decoded.losses.map((loss, index) => (
              <li key={`${index}:${loss}`} className="font-mono text-xs text-grave">
                {loss}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 border-t border-grave pt-4">
        <p className="font-display text-lg text-bone">Embalm</p>
        <div className="flex flex-wrap gap-2">
          {handler.exporters.map((exporter) => (
            <button
              key={exporter.id}
              type="button"
              disabled={exporting !== null}
              onClick={() => void runExport(exporter.id)}
              className="rounded-none border border-phosphor px-4 py-2 font-mono text-xs text-phosphor hover:bg-phosphor hover:text-bg disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
            >
              {exporting === exporter.id ? 'Exporting…' : exporter.label}
            </button>
          ))}
          <button
            type="button"
            disabled={reportBusy}
            onClick={() => void runReport()}
            className="rounded-none border border-grave px-4 py-2 font-mono text-xs text-bone hover:border-bone disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
          >
            {reportBusy ? 'Building report…' : 'Preservation report (JSON)'}
          </button>
        </div>
        {embalmError !== null ? (
          <p role="alert" className="font-mono text-xs text-ember">
            {embalmError}
          </p>
        ) : null}
      </div>

      <section aria-label="Archaeologist note" className="flex flex-col gap-2 border-t border-grave pt-4">
        <p className="font-display text-lg text-bone">Archaeologist note</p>
        <p className="font-mono text-sm text-bone">{staticNote(format, decoded.fidelity)}</p>
        <label className="flex items-start gap-2 font-mono text-xs text-grave">
          <input
            type="checkbox"
            checked={noteConsent}
            onChange={(event) => setNoteConsent(event.target.checked)}
            className="mt-0.5 accent-phosphor focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
          />
          <span>
            Optional: send this file&apos;s format and technical facts (not the file, its name or its hash) to the
            Revenant server, which asks an AI model for a short note. This metadata leaves your browser.
          </span>
        </label>
        <button
          type="button"
          disabled={!noteConsent || aiNote.state === 'busy'}
          onClick={() => void askForNote()}
          className="self-start rounded-none border border-spectral px-4 py-2 font-mono text-xs text-spectral disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
        >
          {aiNote.state === 'busy' ? 'Asking…' : 'Ask for an AI note'}
        </button>
        <p role="status" aria-live="polite" className="font-mono text-sm text-bone">
          {aiNote.state === 'done' && aiNote.text ? `AI note: ${aiNote.text}` : null}
          {aiNote.state === 'failed' ? 'The AI note is unavailable right now; the note above is all you need.' : null}
        </p>
      </section>
    </section>
  );
}
