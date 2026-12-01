/**
 * @file        src/handlers/flash/View.tsx
 * @purpose     Flash View: plays the SWF inside the sandboxed /sandbox/flash.html frame (blueprint 18.4)
 *              and shows header facts plus a plain fallback when playback is unavailable.
 * @layer       handler (React for DOM view only; decode stays pure)
 * @keyFunctions
 *   - FlashView(props): ReactElement
 * @invariants  Ruffle never runs in the app document. Playback only starts after a user click. Each
 *              play creates a fresh frame; the old one is removed with its listener.
 * @security    iframe sandbox="allow-scripts" only (opaque origin, no navigation or popups). SWF bytes
 *              go by postMessage; replies are accepted only from that frame's window, with origin
 *              "null" and an exact schema. The frame locks connect-src to 'none' before the SWF runs.
 * @tests       src/handlers/flash/View.test.tsx
 * @spec        handler-flash spec (REQ-FL-4), blueprint §8.1, §18.4, security contract rule 10
 */

import React, { useEffect, useRef, useState } from 'react';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { SwfPayload } from './decode.ts';

export const SANDBOX_URL = '/sandbox/flash.html';
export const SANDBOX_CHANNEL = 'revenant-flash-v1';
const READY_TIMEOUT_MS = 20_000;

type Status = 'idle' | 'loading' | 'playing' | 'unavailable' | 'error';

/** Exact shape check for messages from the sandbox frame. */
export function parseSandboxMessage(data: unknown): { type: 'ready' } | { type: 'status'; status: Status } | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const msg = data as Record<string, unknown>;
  if (msg.channel !== SANDBOX_CHANNEL) return null;
  const keys = Object.keys(msg);
  if (msg.type === 'ready' && keys.length === 2) return { type: 'ready' };
  if (
    msg.type === 'status' &&
    keys.length === 3 &&
    (msg.status === 'playing' || msg.status === 'unavailable' || msg.status === 'error')
  ) {
    return { type: 'status', status: msg.status };
  }
  return null;
}

export interface FlashViewProps {
  decoded: Decoded<SwfPayload>;
  format: FormatInfo;
}

export function FlashView({ decoded }: FlashViewProps): React.ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const teardownRef = useRef<(() => void) | null>(null);
  const [status, setStatus] = useState<Status>('idle');

  useEffect(() => () => teardownRef.current?.(), []);

  const play = (): void => {
    const host = hostRef.current;
    if (!host) return;
    teardownRef.current?.();
    setStatus('loading');

    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('title', 'Sandboxed Flash player');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.src = SANDBOX_URL;
    frame.className = 'block h-[360px] w-full border-0';

    let sent = false;
    const onMessage = (event: MessageEvent): void => {
      if (event.source !== frame.contentWindow || event.origin !== 'null') return;
      const msg = parseSandboxMessage(event.data);
      if (!msg) return;
      if (msg.type === 'ready' && !sent) {
        sent = true;
        clearTimeout(readyTimer);
        const copy = decoded.payload.bytes.slice();
        frame.contentWindow?.postMessage({ channel: SANDBOX_CHANNEL, type: 'load', bytes: copy.buffer }, '*', [copy.buffer]);
      } else if (msg.type === 'status') {
        setStatus(msg.status);
      }
    };
    const readyTimer = setTimeout(() => {
      if (!sent) setStatus('unavailable');
    }, READY_TIMEOUT_MS);

    window.addEventListener('message', onMessage);
    host.replaceChildren(frame);
    teardownRef.current = () => {
      clearTimeout(readyTimer);
      window.removeEventListener('message', onMessage);
      frame.remove();
      teardownRef.current = null;
    };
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
            onClick={play}
            className="rounded-none border border-phosphor px-4 py-2 text-phosphor hover:bg-phosphor hover:text-bg focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
          >
            Click to reanimate (Ruffle)
          </button>
        ) : null}
        <p role="status" aria-live="polite" className="text-grave">
          {status === 'loading' ? 'Starting the sandboxed player… press play inside the frame if it asks.' : null}
          {status === 'playing' ? 'Playing in a sandbox: no network, no scripting bridge, no links.' : null}
        </p>
        {status === 'unavailable' || status === 'error' ? (
          <p role="alert" className="text-ember">
            {status === 'unavailable'
              ? 'The Flash player could not start in this browser.'
              : 'Ruffle could not play this movie.'}{' '}
            The SWF header was read successfully; you can still export the original file.
          </p>
        ) : null}
        <div ref={hostRef} className="mt-3 w-full" />
      </div>
    </div>
  );
}

export default FlashView;
