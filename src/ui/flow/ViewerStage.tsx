/**
 * @file        src/ui/flow/ViewerStage.tsx
 * @purpose     Viewer stage: decode progress, generic decode-error panel with a back action, and the
 *              resolved handler View with preservation facts and losses once a payload exists.
 * @layer       ui/flow (React DOM only; handlers supply the format-specific View)
 * @keyFunctions
 *   - ViewerStage(props: ViewerStageProps): ReactElement
 * @invariants  Handler lookup is by chosen.handlerId only; unknown handlers degrade to a generic
 *              UNSUPPORTED panel instead of throwing; no network, no persistence.
 * @security    Error copy is fixed text plus the RevenantError message (already generic); payload
 *              rendering is delegated to handler Views, which render text nodes only.
 * @tests       src/ui/flow/ViewerStage.test.tsx
 * @spec        blueprint §12 (B1 shell wiring), .kiro/steering/handler-contract.md
 */

import React from 'react';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import { getHandler } from '../../core/registry.ts';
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

/** Resolves the chosen handler and renders its View; unknown handlers show a generic error. */
export function ViewerStage({
  filename,
  chosen,
  decoded,
  progress,
  note,
  error,
  onBack,
}: ViewerStageProps): React.ReactElement {
  const handler = chosen ? getHandler(chosen.handlerId) : undefined;
  const format: FormatInfo | undefined = handler?.formats.find((f) => f.id === chosen?.formatId);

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

  return (
    <section
      aria-label="Revenant viewer"
      className="flex w-full max-w-4xl flex-col gap-6 rounded-none border border-grave bg-surface p-6"
    >
      <header className="flex flex-col gap-1">
        <p className="font-mono text-sm text-grave">{filename}</p>
        <h2 className="font-display text-2xl text-bone">{format.name}</h2>
        <p className="font-mono text-sm text-grave">{format.software}</p>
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
    </section>
  );
}
