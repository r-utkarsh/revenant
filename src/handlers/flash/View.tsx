/**
 * @file        src/handlers/flash/View.tsx
 * @purpose     Flash View: attempts playback through a same-origin self-hosted Ruffle build; shows a
 *              clear fallback with header facts when Ruffle is unavailable.
 * @layer       handler (React for DOM view only; decode stays pure)
 * @keyFunctions
 *   - FlashView(props): ReactElement
 * @invariants  Audio/animation only starts after user click; Blob URL revoked on unmount; no innerHTML
 *              with file-derived content.
 * @security    Ruffle script loaded only from /ruffle/ruffle.js (same origin); facts rendered as text.
 * @tests       src/handlers/flash/View.test.tsx
 * @spec        handler-flash spec (REQ-FL-4), blueprint §8.1, §14
 */

import React, { useEffect, useRef, useState } from 'react';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { SwfPayload } from './decode.ts';

declare global {
  interface Window {
    RufflePlayer?: {
      newest: () => { createPlayer: () => HTMLElement & { load: (src: string) => Promise<void> } };
    };
  }
}

export interface FlashViewProps {
  decoded: Decoded<SwfPayload>;
  format: FormatInfo;
}

function loadRuffleScript(): Promise<void> {
  if (window.RufflePlayer) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-ruffle]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('ruffle load failed')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = '/ruffle/ruffle.js';
    script.async = true;
    script.dataset.ruffle = 'true';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('ruffle load failed'));
    document.head.appendChild(script);
  });
}

export function FlashView({ decoded }: FlashViewProps): React.ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const play = async (): Promise<void> => {
    setStatus('loading');
    setError(null);
    try {
      await loadRuffleScript();
      const factory = window.RufflePlayer?.newest();
      if (!factory) {
        setStatus('unavailable');
        return;
      }
      const host = hostRef.current;
      if (!host) return;
      host.replaceChildren();
      const player = factory.createPlayer();
      player.style.width = '100%';
      player.style.height = '360px';
      host.appendChild(player);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(new Blob([decoded.payload.bytes as BlobPart], { type: 'application/x-shockwave-flash' }));
      urlRef.current = url;
      await player.load(url);
      setStatus('ready');
    } catch (err) {
      setStatus('unavailable');
      setError(err instanceof Error ? err.message : 'Ruffle could not load this SWF');
    }
  };

  const { payload } = decoded;
  return (
    <div className="flex w-full flex-col gap-4 font-mono text-sm text-bone">
      <div className="grid grid-cols-2 gap-2 border border-grave p-3 md:grid-cols-4">
        <div><span className="block text-xs text-grave">Signature</span>{payload.signature}</div>
        <div><span className="block text-xs text-grave">Version</span>{payload.version}</div>
        <div><span className="block text-xs text-grave">Frames</span>{payload.frameCount ?? 'unknown'}</div>
        <div><span className="block text-xs text-grave">Frame rate</span>{payload.frameRate ?? 'unknown'}</div>
      </div>

      <div className="border border-grave bg-bg p-3">
        {status === 'idle' ? (
          <button
            type="button"
            onClick={() => void play()}
            className="rounded-none border border-phosphor px-4 py-2 text-phosphor hover:bg-phosphor hover:text-bg focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
          >
            Click to reanimate (Ruffle)
          </button>
        ) : null}
        {status === 'loading' ? <p className="text-grave">Loading Ruffle…</p> : null}
        {status === 'unavailable' ? (
          <p className="text-ember">
            Ruffle player is not available at <code>/ruffle/ruffle.js</code>. {error ? `(${error}) ` : ''}
            The SWF header was read successfully; you can still export the original file.
          </p>
        ) : null}
        {status === 'error' ? <p className="text-ember">{error}</p> : null}
        <div ref={hostRef} className="mt-3 w-full" />
      </div>
    </div>
  );
}

export default FlashView;
