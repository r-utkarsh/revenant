/**
 * @file        src/handlers/images/View.tsx
 * @purpose     Canvas renderer for decoded PCX/TGA images: sharp-pixel zoom (1×, 2×, 8×, Fit) on a
 *              checkerboard, and the colours the picture actually uses when there are 256 or fewer.
 * @layer       handler (React for the DOM view only; decode stays pure)
 * @keyFunctions
 *   - uniqueColours(image: ImageRgba, limit: number): string[]
 *   - ImageView(props): ReactElement
 * @invariants  Canvas is sized to the image; painting is deterministic; no network, no file I/O.
 *              The colour strip is counted from the decoded pixels, so it never claims a palette the
 *              file did not use.
 * @security    Pixel data only; no HTML injection; canvas context absence degrades to an empty canvas.
 * @tests       src/handlers/images/View.test.tsx
 * @spec        handler-images spec (REQ-IM-6), blueprint §8.5, DESIGN.md (10 Viewer PCX / TGA)
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { ImageRgba } from './decode.ts';

export interface ImageViewProps {
  decoded: Decoded<ImageRgba>;
  format: FormatInfo;
}

type Zoom = 1 | 2 | 8 | 'fit';
const ZOOM_LEVELS: Zoom[] = [1, 2, 8, 'fit'];
/** Counting colours walks every pixel; above this size the strip is skipped. */
const COLOUR_SCAN_MAX_PIXELS = 4_000_000;
const STRIP_MAX = 256;

/** Distinct colours in first-seen order, stopping once `limit` are found. */
export function uniqueColours(image: ImageRgba, limit = 12): string[] {
  const seen = new Set<number>();
  const colours: string[] = [];
  const { data } = image;
  for (let i = 0; i + 3 < data.length && colours.length < limit; i += 4) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const a = data[i + 3] ?? 0;
    const key = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
    if (!seen.has(key)) {
      seen.add(key);
      colours.push(`rgba(${r},${g},${b},${a / 255})`);
    }
  }
  return colours;
}

export function ImageView({ decoded }: ImageViewProps): React.ReactElement {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState<Zoom>('fit');
  const { width, height, data } = decoded.payload;
  const scannable = width * height <= COLOUR_SCAN_MAX_PIXELS;
  const colours = useMemo(
    () => (scannable ? uniqueColours(decoded.payload, STRIP_MAX + 1) : []),
    [decoded.payload, scannable],
  );

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof ImageData === 'undefined') {
      return;
    }
    const pixels = new Uint8ClampedArray(data);
    const imageData = new ImageData(pixels, width, height);
    ctx.putImageData(imageData, 0, 0);
  }, [data, width, height]);

  const size: React.CSSProperties =
    zoom === 'fit'
      ? { width: '100%', maxWidth: `${Math.max(width * 8, 512)}px`, height: 'auto' }
      : { width: `${width * zoom}px`, height: `${height * zoom}px`, maxWidth: 'none' };

  return (
    <div className="flex w-full flex-col gap-4">
      <div role="group" aria-label="Zoom" className="flex flex-wrap items-center gap-2">
        <span className="lbl mr-1.5">Zoom</span>
        {ZOOM_LEVELS.map((level) => (
          <button
            key={String(level)}
            type="button"
            aria-pressed={zoom === level}
            onClick={() => setZoom(level)}
            className="toggle toggle-fill"
          >
            {level === 'fit' ? 'Fit' : `${level}×`}
          </button>
        ))}
        <span className="ml-2 text-xs text-muted">Pixels stay sharp: no smoothing.</span>
      </div>

      <div
        className="flex items-center justify-center overflow-auto border border-grave bg-surface p-6"
        style={{
          backgroundImage:
            'linear-gradient(45deg, var(--checker) 25%, transparent 25%, transparent 75%, var(--checker) 75%), linear-gradient(45deg, var(--checker) 25%, transparent 25%, transparent 75%, var(--checker) 75%)',
          backgroundSize: '24px 24px',
          backgroundPosition: '0 0, 12px 12px',
        }}
      >
        <canvas
          ref={ref}
          width={width}
          height={height}
          aria-label={`Decoded image ${width} by ${height}`}
          style={{ imageRendering: 'pixelated', display: 'block', ...size }}
        />
      </div>

      {!scannable ? (
        <p className="text-xs text-muted">Colour count skipped: the image is larger than 4 megapixels.</p>
      ) : colours.length > STRIP_MAX ? (
        <p className="text-xs text-muted">More than {STRIP_MAX} colours: a true-colour picture with no palette strip.</p>
      ) : (
        <div>
          <p className="lbl mb-2">Colours used · {colours.length}</p>
          <div className="grid max-w-[560px] grid-cols-[repeat(16,minmax(0,1fr))] gap-0.5" aria-label="Colours used">
            {colours.map((colour) => (
              <i key={colour} className="block aspect-square w-full border border-grave" style={{ backgroundColor: colour }} title={colour} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default ImageView;
