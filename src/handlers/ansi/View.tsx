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
      <p role="alert" className="border border-ember p-4 text-[13px] text-ember">
        This art is too large to draw ({cols} × {rows} cells). The TXT and SAUCE JSON exports still work.
      </p>
    );
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <div role="group" aria-label="Display controls" className="flex flex-wrap items-center gap-2.5">
        <button type="button" className="toggle" aria-pressed={ice} onClick={() => setIce((on) => !on)}>
          iCE colours · {ice ? 'on' : 'off'}
        </button>
        <button type="button" className="toggle" aria-pressed={crt} onClick={() => setCrt((on) => !on)}>
          CRT filter · {crt ? 'on' : 'off'}
        </button>
      </div>
      <div className="overflow-auto border border-grave bg-black p-3 md:p-6">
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
      <p className="text-xs text-muted">
        {cols} × {rows} cells, drawn with an 8×16 VGA font.{ice ? ' iCE: blink shows as a bright background.' : ''}
      </p>
    </div>
  );
}

export default AnsiView;
