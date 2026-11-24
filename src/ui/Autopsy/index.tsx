/**
 * @file        src/ui/Autopsy/index.tsx
 * @purpose     Crypt shell Autopsy: toe tag with filename, size, short SHA-256, format, confidence
 *              meter, evidence list, format-candidate selector and the primary Resurrect action.
 * @layer       ui (design tokens from CSS vars; no core imports)
 * @keyFunctions
 *   - Autopsy(props?: AutopsyProps): ReactElement
 * @invariants  Purely presentational; no network, no persistence (Morgue drawer holds history).
 * @security    No user ids or raw paths rendered (filename is sanitised upstream); no scripts/HTML.
 * @tests       src/ui/Autopsy/index.test.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import React from 'react';

export interface AutopsyCandidate {
  handlerId: string;
  formatId: string;
  confidence: number;
  evidence: string[];
}

export interface AutopsyProps {
  filename?: string;
  sizeBytes?: number;
  sha256?: string;
  formatId?: string;
  confidence?: number;
  evidence?: string[];
  candidates?: AutopsyCandidate[];
  selectedFormatId?: string;
  onSelectCandidate?: (candidate: AutopsyCandidate) => void;
  onResurrect?: () => void;
  canResurrect?: boolean;
}

function shortSha(sha256: string | undefined): string {
  const clean = sha256 ?? '';
  return clean.slice(0, 8);
}

function humanBytes(bytes: number | undefined): string {
  const n = bytes ?? 0;
  if (n < 1024) {
    return `${n} B`;
  }
  if (n < 1024 * 1024) {
    return `${(n / 1024).toFixed(1)} KB`;
  }
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function Autopsy({
  filename = 'unknown',
  sizeBytes,
  sha256,
  formatId = 'unknown',
  confidence = 0,
  evidence = [],
  candidates = [],
  selectedFormatId,
  onSelectCandidate,
  onResurrect,
  canResurrect = true,
}: AutopsyProps): React.ReactElement {
  const short = shortSha(sha256);
  const pct = Math.max(0, Math.min(100, Math.round((confidence || 0) * 100)));

  return (
    <section aria-label="Autopsy" className="flex w-full flex-col gap-6 rounded-none border border-grave bg-surface p-6">
      <header className="flex items-baseline justify-between gap-4">
        <h2 className="font-display text-2xl text-bone">Autopsy</h2>
        <p className="font-mono text-sm text-grave">{formatId}</p>
      </header>

      <div className="flex flex-col gap-2" data-testid="toe-tag">
        <p className="font-mono text-xl text-bone">{filename}</p>
        <p className="font-mono text-sm text-grave">{humanBytes(sizeBytes)}</p>
        <p className="font-mono text-sm text-grave">sha {short}</p>
        <div
          className="h-2 w-full bg-grave"
          role="meter"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Confidence"
        >
          <div className="h-full bg-phosphor" style={{ width: `${pct}%` }} />
        </div>
        <p className="font-mono text-sm text-bone">{pct}%</p>
        <ul className="flex flex-col gap-1">
          {evidence.map((e) => (
            <li key={e} className="font-mono text-sm text-grave">
              {e}
            </li>
          ))}
        </ul>
      </div>

      {candidates.length > 0 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="font-mono text-sm text-bone">Format candidates</legend>
          <div className="flex flex-wrap gap-2">
            {candidates.map((candidate) => {
              const selected = candidate.formatId === selectedFormatId;
              return (
                <button
                  key={`${candidate.handlerId}:${candidate.formatId}`}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectCandidate?.(candidate)}
                  className={
                    selected
                      ? 'rounded-none border border-phosphor px-4 py-2 font-mono text-sm text-phosphor'
                      : 'rounded-none border border-grave px-4 py-2 font-mono text-sm text-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor'
                  }
                >
                  {candidate.formatId} {Math.round(candidate.confidence * 100)}%
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => onResurrect?.()}
          disabled={!canResurrect}
          className="rounded-none border border-phosphor px-6 py-3 font-mono text-sm text-phosphor focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor disabled:cursor-not-allowed disabled:border-grave disabled:text-grave"
        >
          Resurrect
        </button>
      </div>
    </section>
  );
}
