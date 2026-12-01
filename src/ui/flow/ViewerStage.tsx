/**
 * @file        src/ui/flow/ViewerStage.tsx
 * @purpose     Viewer stage: decode progress with abort, the plain decode-failed panel, and the viewer
 *              (format View beside the details column: toe tag, Facts, Fidelity, Embalm, Archaeologist
 *              note). Phones get View / Facts / Embalm tabs.
 * @layer       ui/flow (React DOM only; handlers supply the format-specific View)
 * @keyFunctions
 *   - ViewerStage(props: ViewerStageProps): ReactElement
 * @invariants  Handler lookup is by chosen.handlerId only; unknown handlers degrade to a generic
 *              UNSUPPORTED panel instead of throwing; exports/downloads use Blob URLs revoked after click.
 * @security    Error copy is the error code plus the RevenantError message only (no internals);
 *              payload rendering is delegated to handler Views; the report holds metadata only; download
 *              filenames are sanitised. The AI note needs the consent box and a click (rule 18).
 * @tests       src/ui/flow/ViewerStage.test.tsx
 * @spec        blueprint §12 (B1 shell wiring, E1 Embalm panel), DESIGN.md (07 Decoding, 08-12 Viewers)
 */

import React, { useId, useState } from 'react';
import type { Decoded, Fidelity, FormatInfo } from '../../core/types.ts';
import { RevenantError } from '../../core/types.ts';
import { getHandler } from '../../core/registry.ts';
import { buildReport, downloadReportJson } from '../../core/report.ts';
import { sha256Hex } from '../../core/hash.ts';
import { sanitiseFilename } from '../../core/sanitise.ts';
import { buildNoteRequest, requestNote, staticNote } from './note-client.ts';
import { creditRows, describeFacts } from './facts.ts';
import { MiniTag } from '../ToeTag/index.tsx';
import { SpinnerIcon, WarnIcon } from '../icons.tsx';
import { ACCENT_TEXT, formatAccent } from '../format.ts';
import '../../handlers/index.ts';
import type { ChosenFormat } from './intake.ts';

export interface ViewerStageProps {
  filename: string;
  chosen: ChosenFormat | null;
  decoded: Decoded<unknown> | null;
  progress: number;
  note?: string;
  error: { code: string; message: string } | null;
  /** Returns to the Autopsy for the same file (pick another format); also aborts a running decode. */
  onBack?: () => void;
  /** Returns to the drop zone for a new file. Falls back to onBack when absent. */
  onExhumeAnother?: () => void;
  /** Optional intake metadata for the preservation report. */
  sha256?: string;
  sizeBytes?: number;
}

function DecodeFailed({
  code,
  message,
  onBack,
  onExhumeAnother,
}: {
  code: string;
  message: string;
  onBack?: () => void;
  onExhumeAnother?: () => void;
}): React.ReactElement {
  return (
    <main className="flex flex-1 items-center justify-center px-[18px] py-12 md:px-10">
      <section
        aria-label="Decode failed"
        className="panel flex min-h-[360px] w-full max-w-[600px] flex-col items-center justify-center gap-4 border-blood p-8 text-center"
      >
        <WarnIcon size={56} className="text-ember" />
        <h1 className="disp text-[34px]">Decode failed</h1>
        <div role="alert" className="flex max-w-[440px] flex-col gap-1">
          <p>The file could not be decoded.</p>
          <p className="text-[13px] text-ash">{message}</p>
        </div>
        <p className="text-xs tracking-[0.1em] text-ember">CODE · {code}</p>
        <div className="flex flex-wrap justify-center gap-3">
          {onBack ? (
            <button type="button" className="btn" onClick={onBack}>
              Back to Autopsy
            </button>
          ) : null}
          {onExhumeAnother ? (
            <button type="button" className="btn btn-ghost" onClick={onExhumeAnother}>
              Exhume another
            </button>
          ) : null}
        </div>
      </section>
    </main>
  );
}

function Decoding({ progress, note, onBack }: { progress: number; note?: string; onBack?: () => void }): React.ReactElement {
  const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
  return (
    <main className="flex flex-1 items-center justify-center px-[18px] py-12 md:px-10">
      <section
        aria-label="Decoding"
        className="panel flex min-h-[360px] w-full max-w-[600px] flex-col items-center justify-center gap-4 border-spectral p-8 text-center"
      >
        <SpinnerIcon className="spin text-spectral" />
        <h1 className="disp text-[34px]">Stitching it back together…</h1>
        <div
          className="meter h-3 w-full max-w-[420px]"
          role="progressbar"
          aria-label="Decode progress"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ width: `${pct}%`, background: 'var(--spectral)' }} />
        </div>
        <p role="status" aria-live="polite" className="text-[13px] text-ash">
          {pct}%{note ? ` · ${note}` : ''}
        </p>
        {onBack ? (
          <button type="button" className="btn btn-ghost" onClick={onBack}>
            Abort and go back
          </button>
        ) : null}
      </section>
    </main>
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

const FIDELITY_BADGE: Record<Fidelity, string> = {
  full: 'border-phosphor text-phosphor',
  partial: 'border-ember text-ember',
  degraded: 'border-blood text-ember',
};

type Tab = 'view' | 'facts' | 'embalm';
const TABS: { id: Tab; label: string }[] = [
  { id: 'view', label: 'View' },
  { id: 'facts', label: 'Facts' },
  { id: 'embalm', label: 'Embalm' },
];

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
  const [tab, setTab] = useState<Tab>('view');
  const tabsId = useId();
  const exhume = onExhumeAnother ?? onBack;

  if (error !== null) {
    return <DecodeFailed code={error.code} message={error.message} onBack={onBack} onExhumeAnother={onExhumeAnother} />;
  }

  if (chosen === null || handler === undefined || format === undefined) {
    return (
      <DecodeFailed
        code="UNSUPPORTED"
        message="No decoder is registered for this format."
        onBack={onBack}
        onExhumeAnother={onExhumeAnother}
      />
    );
  }

  if (decoded === null) {
    return <Decoding progress={progress} note={note} onBack={onBack} />;
  }

  const View = handler.View;
  const facts = describeFacts(decoded.facts);
  const accent = formatAccent(chosen.formatId);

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

  // Below md the columns collapse into tabs; at md and up every section shows.
  const shown = (t: Tab): string => (tab === t ? 'flex' : 'hidden md:flex');

  return (
    <main
      aria-label="Revenant viewer"
      className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col md:flex-row md:flex-wrap md:items-start md:gap-8 md:px-10 md:py-8"
    >
      <div role="tablist" aria-label="Viewer sections" className="flex w-full border-b border-grave md:hidden">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`${tabsId}-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`${tabsId}-${t.id}-panel`}
            onClick={() => setTab(t.id)}
            className={`min-h-[44px] flex-1 text-xs uppercase tracking-[0.1em] ${
              tab === t.id ? 'border-b-2 border-phosphor text-phosphor' : 'text-muted'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <section
        id={`${tabsId}-view-panel`}
        aria-labelledby={`${tabsId}-view`}
        className={`${shown('view')} min-w-0 flex-col gap-4 p-[18px] md:flex-[999_1_560px] md:p-0`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className={`lbl ${accent === 'neutral' ? '' : ACCENT_TEXT[accent]}`}>{format.name}</p>
            <h1 className="disp break-all text-[28px] leading-[1.1] md:text-[34px]">{filename}</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            {onBack && onExhumeAnother ? (
              <button type="button" className="btn btn-quiet btn-sm" onClick={onBack}>
                Choose another format
              </button>
            ) : null}
            {exhume ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={exhume}>
                Exhume another
              </button>
            ) : null}
          </div>
        </div>

        <View decoded={decoded} format={format} />
      </section>

      <aside aria-label="Details" className="flex min-w-0 flex-col gap-5 p-[18px] md:max-w-[400px] md:flex-[1_1_340px] md:p-0">
        <div className={`${shown('facts')} flex-col gap-5`}>
          <MiniTag filename={filename} sizeBytes={sizeBytes} sha256={sha256} credits={creditRows(decoded.facts)} />

          <section id={`${tabsId}-facts-panel`} aria-label="Facts" className="sec">
            <h2 className="disp text-2xl">Facts</h2>
            {facts.length === 0 ? (
              <p className="text-[13px] text-ash">This format reports no header facts.</p>
            ) : (
              <dl>
                {facts.map((row, index) => (
                  <div key={`${index}:${row.label}`} className="kv">
                    <dt>{row.label}</dt>
                    <dd className="m-0">{row.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          <section aria-label="Fidelity" className="sec">
            <div className="flex items-center justify-between gap-3">
              <h2 className="disp text-2xl">Fidelity</h2>
              <span className={`border px-3 py-[3px] text-xs uppercase tracking-[0.1em] ${FIDELITY_BADGE[decoded.fidelity]}`}>
                {decoded.fidelity}
              </span>
            </div>
            {decoded.losses.length > 0 ? (
              <>
                <p className="lbl">Losses</p>
                <ul className="flex list-disc flex-col gap-1 pl-[18px] text-[13px] text-ash">
                  {decoded.losses.map((loss, index) => (
                    <li key={`${index}:${loss}`}>{loss}</li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        </div>

        <section id={`${tabsId}-embalm-panel`} aria-label="Embalm" className={`sec ${shown('embalm')}`}>
          <h2 className="disp text-2xl">Embalm</h2>
          <div className="flex flex-wrap gap-2">
            {handler.exporters.map((exporter) => (
              <button
                key={exporter.id}
                type="button"
                disabled={exporting !== null}
                onClick={() => void runExport(exporter.id)}
                className="btn btn-ghost btn-sm"
              >
                {exporting === exporter.id ? 'Exporting…' : exporter.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-sm" disabled={reportBusy} onClick={() => void runReport()}>
            {reportBusy ? 'Building report…' : 'Preservation report · JSON'}
          </button>
          <p className="text-xs text-muted">The report lists each export with its SHA-256.</p>
          {embalmError !== null ? (
            <p role="alert" className="text-xs text-ember">
              {embalmError}
            </p>
          ) : null}
        </section>

        <section aria-label="Archaeologist note" className={`sec ${shown('facts')}`}>
          <h2 className="disp text-2xl">Archaeologist note</h2>
          <p className="text-[13px] text-ash">{staticNote(format, decoded.fidelity)}</p>
          <label className="flex items-start gap-2.5 text-xs text-muted">
            <input
              type="checkbox"
              checked={noteConsent}
              onChange={(event) => setNoteConsent(event.target.checked)}
              className="m-0 h-[18px] w-[18px] flex-none accent-phosphor"
            />
            <span>
              Ask the AI for a fresher note. Sends this file&apos;s format and technical facts (never the file, its name or its
              hash) to this site&apos;s /api/note, so that metadata leaves your browser. Off by default.
            </span>
          </label>
          <button
            type="button"
            disabled={!noteConsent || aiNote.state === 'busy'}
            onClick={() => void askForNote()}
            className="btn btn-ghost btn-sm self-start border-spectral text-spectral-soft"
          >
            {aiNote.state === 'busy' ? 'Asking…' : 'Ask for an AI note'}
          </button>
          <p role="status" aria-live="polite" className="text-[13px] text-bone">
            {aiNote.state === 'done' && aiNote.text ? `AI note: ${aiNote.text}` : null}
            {aiNote.state === 'failed' ? 'The AI note is unavailable right now; the note above is all you need.' : null}
          </p>
        </section>
      </aside>
    </main>
  );
}
