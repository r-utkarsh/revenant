/**
 * @file        src/ui/Morgue/index.tsx
 * @purpose     Crypt Morgue, metadata-only history: the recent list beside the drop zone and the full
 *              drawer opened from the header, each with a Clear action and an empty state.
 * @layer       ui (design tokens from CSS vars; types from core Morgue contract)
 * @keyFunctions
 *   - Morgue(props?: MorgueProps): ReactElement
 *   - MorgueDrawer(props: MorgueDrawerProps): ReactElement | null
 * @invariants  Renders metadata only (name, size, sha256, formatId, timestamp). The drawer is a modal
 *              dialog: focus moves into it, Tab stays inside, Escape closes it, focus returns after.
 * @security    No file bytes, no user ids; names are display-only text (sanitised on read).
 * @tests       src/ui/Morgue/index.test.tsx
 * @spec        blueprint §12 (B1 Morgue drawer), DESIGN.md (13 Morgue drawer)
 */

import React, { useEffect, useRef } from 'react';
import type { MorgueEntry } from '../../core/morgue.ts';
import { BrandMark, CloseIcon } from '../icons.tsx';
import { ACCENT_BORDER, ACCENT_TEXT, formatAccent, formatTag, relativeTime } from '../format.ts';

export interface MorgueProps {
  entries?: MorgueEntry[];
  onClear?: () => void;
  /** How many of the newest entries to list here; the drawer shows the rest. */
  limit?: number;
  now?: number;
}

function EmptyMorgue(): React.ReactElement {
  return (
    <div className="panel flex items-center gap-3.5 px-[22px] py-[18px]">
      <BrandMark className="text-muted" />
      <p>No dead files exhumed yet.</p>
    </div>
  );
}

/** Recent exhumations beside the drop zone. */
export function Morgue({ entries = [], onClear, limit = 5, now }: MorgueProps = {}): React.ReactElement {
  const shown = entries.slice(0, limit);
  return (
    <aside aria-label="Morgue" className="flex min-w-0 flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="disp text-[26px] md:text-[32px]">Morgue</h2>
        {entries.length > 0 ? (
          <button type="button" className="btn btn-ghost min-h-[36px] px-3.5 text-xs" onClick={() => onClear?.()}>
            Clear
          </button>
        ) : null}
      </div>
      {shown.length === 0 ? (
        <EmptyMorgue />
      ) : (
        <ul className="panel px-4 py-2">
          {shown.map((entry, index) => (
            <li
              key={entry.id}
              className={`flex items-center justify-between gap-3 py-2.5 ${index < shown.length - 1 ? 'border-b border-grave' : ''}`}
            >
              <div className="min-w-0">
                <p className="break-all font-semibold">{entry.name}</p>
                <p className="text-xs text-muted">
                  {formatTag(entry.formatId)} · {entry.size.toLocaleString('en-US')} B · {entry.sha256.slice(0, 8)}…
                </p>
              </div>
              <span className="flex-none text-xs text-muted">{relativeTime(entry.timestamp, now)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">Metadata only: name, size, hash and format. Never the file itself.</p>
    </aside>
  );
}

export interface MorgueDrawerProps {
  open: boolean;
  entries: MorgueEntry[];
  onClose: () => void;
  onClear: () => void;
  now?: number;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The full Morgue as a right-hand drawer over the page. */
export function MorgueDrawer({ open, entries, onClose, onClear, now }: MorgueDrawerProps): React.ReactElement | null {
  const panelRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div aria-hidden="true" className="absolute inset-0 bg-bg/70" onClick={onClose} />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Morgue"
        className="relative flex w-[480px] max-w-full flex-col border-l border-phosphor bg-surface"
      >
        <div className="flex items-start justify-between gap-3 border-b border-grave px-5 py-6">
          <div>
            <h2 className="disp text-[34px] leading-[1.05]">Morgue</h2>
            <p className="mt-1 text-xs text-muted">Everything you exhumed on this device.</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close the Morgue"
            className="btn btn-ghost min-w-[44px] px-0"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {entries.length === 0 ? (
            <div className="p-5">
              <EmptyMorgue />
            </div>
          ) : (
            <ul>
              {entries.map((entry) => {
                const accent = formatAccent(entry.formatId);
                return (
                  <li key={entry.id} className="flex items-center gap-3.5 border-b border-grave px-5 py-3.5">
                    <span
                      className={`w-[92px] flex-none border py-[3px] text-center text-[11px] uppercase tracking-[0.08em] ${ACCENT_BORDER[accent]} ${
                        accent === 'neutral' ? 'text-ash' : ACCENT_TEXT[accent]
                      }`}
                    >
                      {formatTag(entry.formatId)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-all font-semibold">{entry.name}</p>
                      <p className="text-xs text-muted">
                        {entry.size.toLocaleString('en-US')} B · {entry.sha256.slice(0, 8)}…
                      </p>
                    </div>
                    <span className="flex-none text-xs text-muted">{relativeTime(entry.timestamp, now)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-3.5 border-t border-grave p-5">
          <p className="text-xs text-ash">
            Stored in this browser only (IndexedDB). Metadata: name, size, hash and format. Never the file itself. Only the
            newest 50 are kept; older ones are deleted.
          </p>
          <button type="button" className="btn btn-danger" disabled={entries.length === 0} onClick={onClear}>
            Clear the Morgue
          </button>
        </div>
      </aside>
    </div>
  );
}
