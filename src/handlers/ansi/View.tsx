/**
 * @file        src/handlers/ansi/View.tsx
 * @purpose     Canvas view of the decoded ANSI cell grid, drawn with the same pixel renderer as the PNG
 *              export (bundled 8x16 bitmap font, VGA palette), with iCE-colour and CRT toggles.
 * @layer       handler (React for the DOM view only; decode and rendering stay pure)
 * @keyFunctions
 *   - AnsiView(props: { decoded: Decoded<AnsiCellGrid>; format: FormatInfo }): ReactElement
 * @invariants  The canvas shows exactly the pixels the PNG export writes (plus optional scanlines).
 *              Blinking text animates only when the art uses blink and reduced motion is off.
 * @security    Cells become pixels via a bitmap font; no text or markup from the file reaches the DOM.
 * @tests       src/handlers/ansi/render.test.ts (pixels); the canvas itself needs a real browser
 * @spec        handler-ansi spec (REQ-AN-5), blueprint §8.4, §10.2
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { AnsiCellGrid } from './decode.ts';
import { renderGrid } from './render.ts';

const BLINK_MS = 530;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

interface AnsiViewProps {
  decoded: Decoded<AnsiCellGrid>;
  format: FormatInfo;
}

export function AnsiView({ decoded, format }: AnsiViewProps): React.ReactElement {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [ice, setIce] = useState(false);
  const [crt, setCrt] = useState(false);
  const [blinkOff, setBlinkOff] = useState(false);
  const { cols, rows } = decoded.payload;

  const frame = useMemo(() => {
    try {
      return renderGrid(decoded.payload, { ice, blinkOff });
    } catch {
      return null;
    }
  }, [decoded.payload, ice, blinkOff]);

  useEffect(() => {
    if (!frame?.hasBlink || ice || prefersReducedMotion()) {
      setBlinkOff(false);
      return undefined;
    }
    const id = setInterval(() => setBlinkOff((off) => !off), BLINK_MS);
    return () => clearInterval(id);
  }, [frame?.hasBlink, ice]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !frame || typeof ImageData === 'undefined') return;
    ctx.putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
    if (crt) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      for (let y = 1; y < frame.height; y += 2) ctx.fillRect(0, y, frame.width, 1);
    }
  }, [frame, crt]);

  if (!frame) {
    return (
      <p role="alert" className="font-mono text-sm text-ember">
        This art is too large to draw ({cols} x {rows} cells). The TXT and SAUCE JSON exports still work.
      </p>
    );
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="overflow-auto border border-grave bg-bg">
        <canvas
          ref={ref}
          data-format={format.id}
          width={frame.width}
          height={frame.height}
          className="block h-auto w-full"
          style={{ imageRendering: 'pixelated', maxWidth: `${frame.width * 2}px` }}
          aria-label={`Decoded ANSI art, ${cols} columns by ${rows} rows`}
        />
      </div>
      <div className="flex flex-wrap gap-4 font-mono text-xs text-grave">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={ice} onChange={(e) => setIce(e.target.checked)} className="accent-phosphor" />
          iCE colours (blink becomes bright background)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={crt} onChange={(e) => setCrt(e.target.checked)} className="accent-phosphor" />
          CRT scanlines
        </label>
      </div>
    </div>
  );
}

export default AnsiView;
