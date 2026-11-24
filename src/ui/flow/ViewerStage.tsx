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
import { getHandler } from '../../core/registry.ts';
import { buildReport, downloadReportJson } from '../../core/report.ts';
import { sha256Hex } from '../../core/hash.ts';
import '../../handlers/index.ts';
import type { ChosenFormat } from './intake.ts';

export interface ViewerStageProps {
  filename: string;
  chosen: ChosenFormat | null;
  decoded: Decoded<unknown> | null;
  progress: number;
  note?: string;
  error: { code: string; message: string } | null;
  onBack?: () => void;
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
  URL.revokeObjectURL(url);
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
  sha256,
  sizeBytes,
}: ViewerStageProps): React.ReactElement {
  const handler = chosen ? getHandler(chosen.handlerId) : undefined;
  const format: FormatInfo | undefined = handler?.formats.find((f) => f.id === chosen?.formatId);
  const [exporting, setExporting] = useState<string | null>(null);
  const [reportBusy, setReportBusy] = useState(false);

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
        <p className="font-display text-2xl text-bone">Reanimating…</p>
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
    try {
      const blob = await exporter.run(decoded as never);
      const base = filename.replace(/\.[^.]+$/, '') || 'revenant-export';
      downloadBlob(blob, `${base}.${exporter.extension}`);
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
    setReportBusy(true);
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
        sha256: sha256 ?? '',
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
    } finally {
      setReportBusy(false);
    }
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
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="self-start rounded-none border border-grave px-4 py-2 font-mono text-xs text-bone hover:border-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
          >
            Exhume another
          </button>
        ) : null}
      </header>

      <View decoded={decoded} format={format} />

      {facts.length > 0 ? (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm">
          {facts.map(([key, value]) => (
            <React.Fragment key={key}>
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
            {decoded.losses.map((loss) => (
              <li key={loss} className="font-mono text-xs text-grave">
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
      </div>
    </section>
  );
}
