/**
 * @file        src/ui/icons.tsx
 * @purpose     The crypt's small authored icon set (one stroke weight, square caps): the tombstone
 *              brand mark, lock, drop tombstone, warning, play/pause, close and evidence marks.
 * @layer       ui (presentational SVG only)
 * @invariants  Every icon is decorative (aria-hidden); the text next to it carries the meaning.
 * @security    Static markup; no file-derived data.
 */

import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

/** Tombstone with a cross: the Revenant wordmark glyph. */
export function BrandMark({ size = 28, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className={className}>
      <path d="M6 25V12a8 8 0 0116 0v13z" />
      <path d="M14 9v8M10.5 12h7" />
    </svg>
  );
}

export function LockIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className={className}>
      <rect x="3" y="7" width="10" height="7" />
      <path d="M5 7V5a3 3 0 016 0v2" />
    </svg>
  );
}

/** Tombstone on the ground line, for the drop zone. */
export function TombIcon({ size = 64, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true" className={className}>
      <path d="M14 56V28a18 18 0 0136 0v28z" />
      <path d="M32 22v20M23 30h18" />
      <path d="M6 56h52" />
    </svg>
  );
}

export function WarnIcon({ size = 40, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true" className={className}>
      <path d="M20 5l16 28H4z" />
      <path d="M20 15v8M20 28v1" />
    </svg>
  );
}

/** Quarter arc over a faint ring; rotates while the worker decodes (stops under reduced motion). */
export function SpinnerIcon({ size = 56, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 56 56" fill="none" strokeWidth="2.5" aria-hidden="true" className={className}>
      <circle cx="28" cy="28" r="20" stroke="var(--grave)" />
      <path d="M28 8a20 20 0 0120 20" stroke="currentColor" />
    </svg>
  );
}

export function PlayIcon({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M3 1l12 7-12 7z" />
    </svg>
  );
}

export function PauseIcon({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="currentColor" aria-hidden="true" className={className}>
      <rect x="2" y="1" width="3.5" height="12" />
      <rect x="8.5" y="1" width="3.5" height="12" />
    </svg>
  );
}

export function CloseIcon({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className={className}>
      <path d="M3 3l10 10M13 3L3 13" />
    </svg>
  );
}

export type MarkKind = 'ok' | 'no' | 'dash' | 'next';

const MARK_COLOUR: Record<MarkKind, string> = {
  ok: 'var(--phosphor)',
  no: 'var(--ember)',
  dash: 'var(--muted)',
  next: 'var(--spectral)',
};

/** Evidence and checklist marks: tick, cross, dash and "in progress" chevron. */
export function Mark({ kind }: { kind: MarkKind }): React.ReactElement {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke={MARK_COLOUR[kind]} strokeWidth="2" aria-hidden="true" className="mt-[5px] flex-none">
      {kind === 'ok' ? <path d="M1.5 6.5l3 3 6-7" /> : null}
      {kind === 'no' ? <path d="M2 2l8 8M10 2L2 10" /> : null}
      {kind === 'dash' ? <path d="M2.5 6h7" /> : null}
      {kind === 'next' ? <path d="M4 2l4 4-4 4" /> : null}
    </svg>
  );
}
