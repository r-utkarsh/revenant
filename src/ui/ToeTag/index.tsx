/**
 * @file        src/ui/ToeTag/index.tsx
 * @purpose     The paper toe tag that carries a file's facts (name, size, hash, verdict) and its status
 *              stamp: DECEASED before reanimation, REVENANT after, UNKNOWN when nothing matched.
 * @layer       ui (design tokens from CSS vars; no core imports)
 * @keyFunctions
 *   - ToeTag(props): ReactElement   (the full tag: Autopsy, Reanimate)
 *   - MiniTag(props): ReactElement  (the viewer's summary strip)
 *   - Stamp(props): ReactElement
 * @invariants  Every row is a fact; the stamp is the status and is announced when it changes.
 * @security    Filename is sanitised upstream and rendered as text only.
 * @tests       src/ui/ToeTag/index.test.tsx
 * @spec        blueprint §12, DESIGN.md (Toe tag)
 */

import React from 'react';
import { formatBytes } from '../format.ts';

export type StampStatus = 'DECEASED' | 'REVENANT' | 'UNKNOWN';

export function Stamp({
  status,
  small = false,
  live = false,
  className = '',
}: {
  status: StampStatus;
  small?: boolean;
  /** Announce changes (aria-live) where the status flips in place. */
  live?: boolean;
  className?: string;
}): React.ReactElement {
  return (
    <span
      role={live ? 'status' : undefined}
      aria-live={live ? 'polite' : undefined}
      className={`stamp ${small ? 'stamp-sm' : ''} ${status === 'REVENANT' ? 'stamp-revenant' : ''} ${className}`}
    >
      {status === 'REVENANT' ? 'Revenant' : status === 'UNKNOWN' ? 'Unknown' : 'Deceased'}
    </span>
  );
}

export interface ToeTagRow {
  label: string;
  value: string;
}

export interface ToeTagProps {
  filename?: string;
  /** "Exhibit 004": the number of this exhumation on this device. */
  exhibit?: number;
  rows?: ToeTagRow[];
  status?: StampStatus;
  liveStatus?: boolean;
  className?: string;
}

export function ToeTag({
  filename = 'unknown',
  exhibit,
  rows = [],
  status = 'DECEASED',
  liveStatus = true,
  className = '',
}: ToeTagProps = {}): React.ReactElement {
  return (
    <section aria-label="Toe tag" className={`toe-tag ${className}`} data-testid="toe-tag">
      <p className="text-[11px] uppercase tracking-[0.16em] text-tag-ink">
        Toe tag{exhibit !== undefined ? ` · Exhibit ${String(exhibit).padStart(3, '0')}` : ''}
      </p>
      <h2 className="mb-3.5 mt-1 break-all text-[22px] font-semibold">{filename}</h2>
      {rows.map((row, index) => (
        <div key={row.label} className={`tag-row ${index === rows.length - 1 ? 'border-b-0' : ''}`}>
          <span>{row.label}</span>
          <b>{row.value}</b>
        </div>
      ))}
      <div className="mt-[22px] flex justify-center">
        <Stamp status={status} live={liveStatus} />
      </div>
    </section>
  );
}

export interface MiniTagProps {
  filename: string;
  sizeBytes?: number;
  sha256?: string;
  status?: StampStatus;
  /** Credits written into the file (ANSI SAUCE title, author, group), already sanitised by the handler. */
  credits?: ToeTagRow[];
}

export function MiniTag({ filename, sizeBytes, sha256, status = 'REVENANT', credits = [] }: MiniTagProps): React.ReactElement {
  return (
    <div className="mini-tag flex items-center justify-between gap-3 px-4 py-3.5">
      <div className="min-w-0">
        <b className="block break-all text-sm">{filename}</b>
        <span className="text-xs" title={sha256 ? `SHA-256 ${sha256}` : undefined}>
          {sizeBytes !== undefined ? formatBytes(sizeBytes) : 'size unknown'}
          {sha256 ? ` · ${sha256.slice(0, 8)}…` : ''}
        </span>
        {credits.length > 0 ? (
          <dl aria-label="Credits in the file" className="mt-2 grid grid-cols-[auto_1fr] gap-x-2.5 text-xs">
            {credits.map((row) => (
              <React.Fragment key={row.label}>
                <dt className="uppercase tracking-[0.08em] text-tag-ink">{row.label}</dt>
                <dd className="break-words font-semibold">{row.value}</dd>
              </React.Fragment>
            ))}
          </dl>
        ) : null}
      </div>
      {/* Static in the viewer, so it is not a live region. */}
      <Stamp status={status} small />
    </div>
  );
}
