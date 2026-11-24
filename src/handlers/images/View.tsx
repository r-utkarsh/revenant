/**
 * @file        src/handlers/images/View.tsx
 * @purpose     Canvas renderer for decoded PCX/TGA images: pixelated scaling, zoom controls and a
 *              palette strip derived from the decoded RGBA colours.
 * @layer       handler (React for the DOM view only; decode stays pure)
 * @keyFunctions
 *   - uniqueColours(image: ImageRgba, limit: number): string[]
 *   - ImageView(props): ReactElement
 * @invariants  Canvas is sized to the image; painting is deterministic; no network, no file I/O.
 * @security    Pixel data only; no HTML injection; canvas context absence degrades to an empty canvas.
 * @tests       src/handlers/images/View.test.tsx
 * @spec        handler-images spec (REQ-IM-6), blueprint §8.5
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { ImageRgba } from './decode.ts';

export interface ImageViewProps {
  decoded: Decoded<ImageRgba>;
  format: FormatInfo;
}

const ZOOM_LEVELS = [1, 2, 4] as const;

/** Distinct colours in first-seen order, capped for the palette strip. */
export function uniqueColours(image: ImageRgba, limit = 12): string[] {
  const seen = new Set<string>();
  const colours: string[] = [];
  const { data } = image;
  for (let i = 0; i + 3 < data.length && colours.length < limit; i += 4) {
    const key = `${data[i]},${data[i + 1]},${data[i + 2]},${data[i + 3]}`;
    if (!seen.has(key)) {
      seen.add(key);
      colours.push(`rgba(${data[i]},${data[i + 1]},${data[i + 2]},${(data[i + 3] ?? 0) / 255})`);
    }
  }
  return colours;
}

export function ImageView({ decoded }: ImageViewProps): React.ReactElement {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const { width, height, data } = decoded.payload;
  const palette = useMemo(() => uniqueColours(decoded.payload), [decoded.payload]);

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

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="overflow-auto border border-grave bg-bg p-2">
        <canvas
          ref={ref}
          width={width}
          height={height}
          aria-label={`Decoded image ${width} by ${height}`}
          style={{
            imageRendering: 'pixelated',
            width: `${zoom * 100}%`,
            height: 'auto',
            display: 'block',
            margin: '0 auto',
          }}
        />
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="flex gap-1" aria-label="Zoom">
          {ZOOM_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              aria-pressed={zoom === level}
              onClick={() => setZoom(level)}
              className={
                zoom === level
                  ? 'rounded-none border border-phosphor px-3 py-1 font-mono text-xs text-phosphor'
                  : 'rounded-none border border-grave px-3 py-1 font-mono text-xs text-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor'
              }
            >
              {level}×
            </button>
          ))}
        </div>
        <div className="flex gap-1" aria-label="Palette">
          {palette.map((colour) => (
            <span
              key={colour}
              className="h-4 w-4 border border-grave"
              style={{ backgroundColor: colour }}
              title={colour}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export default ImageView;
