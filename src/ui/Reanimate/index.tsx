/**
 * @file        src/ui/Reanimate/index.tsx
 * @purpose     The reanimation sequence (about 1.5 s): the toe tag swings in, lightning strikes twice
 *              (80 ms on, 120 ms off), the stamp turns DECEASED to REVENANT, a scanline wipe closes it.
 * @layer       ui (CSS-only motion from index.css; no core imports)
 * @keyFunctions
 *   - Reanimate(props?: ReanimateProps): ReactElement
 * @invariants  Never blocks input: decoding already runs in the background and the viewer takes over
 *              when the sequence ends. Under prefers-reduced-motion it is one 150 ms fade; the stamp
 *              still changes and is announced through aria-live.
 * @security    Presentational; no file bytes.
 * @tests       src/ui/Reanimate/index.test.tsx
 * @spec        blueprint §12 (B2 reanimation), DESIGN.md (06 Reanimation sequence)
 */

import React, { useEffect, useRef, useState } from 'react';
import { Stamp } from '../ToeTag/index.tsx';
import { formatBytes } from '../format.ts';

/**
 * Tag, lightning and stamp take 1.1 s; the viewer then enters with a 0.4 s scanline wipe
 * (`.rv-reveal`), so the whole sequence is 1.5 s, under the 1.6 s motion budget (design-system.md).
 */
export const SEQUENCE_MS = 1100;
export const REVEAL_MS = 400;
const REDUCED_MOTION_MS = 300;
/** The stamp turns just after the second flash (0.8 s of 1.1 s). */
const FLIP_AT = 0.73;

export interface ReanimateProps {
  filename?: string;
  sizeBytes?: number;
  /** "Flash movie · 97%" line on the tag. */
  verdict?: string;
  onDone?: () => void;
  /** Override the sequence length; mainly for tests. 0 disables auto-advance. */
  autoAdvanceMs?: number;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

export function Reanimate({
  filename = 'unknown',
  sizeBytes,
  verdict,
  onDone,
  autoAdvanceMs,
}: ReanimateProps = {}): React.ReactElement {
  const [revived, setRevived] = useState(false);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const total = autoAdvanceMs ?? (prefersReducedMotion() ? REDUCED_MOTION_MS : SEQUENCE_MS);
    if (total <= 0) return undefined;
    const flip = setTimeout(() => setRevived(true), Math.round(total * FLIP_AT));
    const done = setTimeout(() => {
      if (doneRef.current) return;
      doneRef.current = true;
      onDoneRef.current?.();
    }, total);
    return () => {
      clearTimeout(flip);
      clearTimeout(done);
    };
    // Runs once per mount: the sequence must not restart when the parent re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main aria-label="Reanimate" className="flex flex-1 flex-col items-center justify-center gap-6 px-[18px] py-12 md:px-10">
      <p className="lbl">Phase 04 · Reanimate</p>
      <div className="rv-frame relative flex h-[360px] w-full max-w-[560px] items-center justify-center overflow-hidden border border-grave bg-bg">
        <div
          aria-hidden="true"
          className="rv-glow absolute inset-0 opacity-0"
          style={{ background: 'radial-gradient(circle at 50% 40%, rgb(139 124 255 / 0.33), var(--bg) 70%)' }}
        />
        <div aria-hidden="true" className="rv-lightning pointer-events-none absolute inset-0 bg-lightning opacity-0" />
        <div className="rv-tag toe-tag relative w-[240px] px-4 pb-4 pt-9 text-xs shadow-[6px_8px_0_#000]">
          <b className="block break-all text-sm">{filename}</b>
          {sizeBytes !== undefined ? <span className="block">{formatBytes(sizeBytes)}</span> : null}
          {verdict ? <span className="block">{verdict}</span> : null}
          <div className="mt-3.5">
            <Stamp status={revived ? 'REVENANT' : 'DECEASED'} small live />
          </div>
        </div>
      </div>
      <p className="text-xs text-muted">Decoding runs underneath; the viewer opens when both are done.</p>
    </main>
  );
}
