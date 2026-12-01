/**
 * @file        src/ui/Gallery/index.tsx
 * @purpose     Crypt Gallery: self-made sample files, each with a small format sketch, its size and an
 *              Exhume action that runs it through the normal intake.
 * @layer       ui (design tokens from CSS vars)
 * @keyFunctions
 *   - Gallery(props?: GalleryProps): ReactElement
 * @invariants  Samples come from the bundle (samples.ts); nothing is downloaded. Thumbnails are
 *              decorative sketches of the format (aria-hidden); the card text carries the facts.
 * @security    Static sample list; no file-derived markup.
 * @tests       src/ui/Gallery/index.test.tsx
 * @spec        blueprint §12 (B2 gallery), DESIGN.md (02 Drop + Gallery)
 */

import React from 'react';
import { formatBytes, formatAccent, ACCENT_BORDER, ACCENT_TEXT } from '../format.ts';
import { GALLERY_SAMPLES, sampleBytes, type GallerySample, type SampleThumb } from './samples.ts';

export interface GalleryProps {
  samples?: GallerySample[];
  onExhume?: (sample: GallerySample) => void;
}

function Thumb({ kind }: { kind: SampleThumb }): React.ReactElement {
  if (kind === 'flash') return <div className="h-10 w-14 bg-phosphor" />;
  if (kind === 'sheet') {
    return (
      <div className="term text-left text-lg leading-[1.1] text-phosphor">
        A1 Ada Lovelace
        <br />
        A2 Grace Hopper
        <br />
        A3 Alan Turing
      </div>
    );
  }
  if (kind === 'tracker') {
    return (
      <div className="flex h-11 items-end gap-1">
        {[20, 36, 28, 44].map((h) => (
          <i key={h} className="block w-2 bg-spectral" style={{ height: h }} />
        ))}
      </div>
    );
  }
  if (kind === 'ansi') {
    return (
      <div className="term text-xl leading-none text-bone">
        ╔══════╗
        <br />║<span className="text-phosphor">██▓▒░</span>║
        <br />
        ╚══════╝
      </div>
    );
  }
  const cells = ['--grave', '--bone', '--bone', '--grave', '--bone', '--bg', '--bg', '--bone'];
  return (
    <div className="grid grid-cols-[repeat(4,12px)]">
      {cells.map((c, i) => (
        <i key={i} className="block h-3 w-3" style={{ background: `var(${c})` }} />
      ))}
    </div>
  );
}

const SIZES = new Map<string, number>();
function sizeOf(sample: GallerySample): number {
  let size = SIZES.get(sample.name);
  if (size === undefined) {
    size = sampleBytes(sample).length;
    SIZES.set(sample.name, size);
  }
  return size;
}

export function Gallery({ samples = GALLERY_SAMPLES, onExhume }: GalleryProps = {}): React.ReactElement {
  return (
    <section aria-label="Gallery" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="disp text-[26px] md:text-[32px]">Gallery</h2>
        <p className="text-xs text-muted">Self-made samples. Nothing was downloaded.</p>
      </div>
      {samples.length === 0 ? (
        <p className="text-ash">No samples in this build.</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
          {samples.map((sample) => {
            const accent = formatAccent(sample.formatId);
            return (
              <li key={sample.name} className="panel flex flex-col gap-3 p-4">
                <div aria-hidden="true" className="flex h-[88px] items-center justify-center overflow-hidden border border-grave bg-bg">
                  <Thumb kind={sample.thumb} />
                </div>
                <div>
                  <p className="font-semibold">{sample.name}</p>
                  <p className="text-xs text-muted">{formatBytes(sizeOf(sample))}</p>
                </div>
                <span className={`chip self-start ${ACCENT_BORDER[accent]} ${accent === 'neutral' ? '' : ACCENT_TEXT[accent]}`}>
                  {sample.formatName}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost min-h-[40px]"
                  aria-label={`Exhume ${sample.name}`}
                  onClick={() => onExhume?.(sample)}
                >
                  Exhume
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
