/**
 * @file        src/handlers/flash/View.tsx
 * @purpose     Flash View: plays the SWF inside the sandboxed /sandbox/flash.html frame (blueprint 18.4)
 *              and shows header facts. Distinct states: corrupt file (player never offered), player
 *              could not start (unavailable), Ruffle could not play the movie (error), and playing.
 * @layer       handler (React for DOM view only; decode stays pure)
 * @keyFunctions
 *   - FlashView(props): ReactElement
 * @invariants  Ruffle never runs in the app document. Playback only starts after a user click and
 *              never for payload.bodyStatus 'corrupt'. "Playing" is shown only after the sandbox
 *              reports the movie loaded. Each play creates a fresh frame; a failed or old frame is
 *              removed with its listener.
 * @security    iframe sandbox="allow-scripts" only (opaque origin, no navigation or popups), allow="autoplay"
 *              so the one user click also starts audio. SWF bytes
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

/** Statuses the sandbox frame may report. */
type FrameStatus = 'playing' | 'unavailable' | 'error';
type Status = 'idle' | 'loading' | FrameStatus;

/** Exact shape check for messages from the sandbox frame. */
export function parseSandboxMessage(data: unknown): { type: 'ready' } | { type: 'status'; status: FrameStatus } | null {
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

/** Fixed status copy. Each state says only what is known to be true at that point. */
export const FLASH_MESSAGES = {
  corruptCws:
    'The SWF header was read, but the compressed body is corrupt, so this movie cannot be played. You can still export the original SWF and the preservation report.',
  corruptFws:
    'The SWF header was read, but the movie body is truncated, so this movie cannot be played. You can still export the original SWF and the preservation report.',
  loading: 'Starting the sandboxed player…',
  playing:
    'The player started. The movie plays in a sandboxed frame with networking, scripting and URL opening disabled. If a speaker icon shows over it, this browser blocked sound: click the movie to unmute.',
  unavailable:
    'The Flash player could not start in this browser, so nothing is playing. This is a player or browser problem, not a problem with the file. You can still export the original SWF.',
  error:
    'The player started, but Ruffle could not play this movie (its Flash support is incomplete). You can still export the original SWF.',
} as const;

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
    // The click on "Click to reanimate" happens in this document. Delegating the autoplay permission
    // lets the frame's audio start from that click, so Ruffle does not ask for a second one.
    frame.setAttribute('allow', 'autoplay');
    frame.src = SANDBOX_URL;
    frame.className = 'block h-full w-full border-0';

    let sent = false;
    let settled = false;
    // A failed player is removed, so a Ruffle error panel never stands in for our message.
    const fail = (next: 'unavailable' | 'error'): void => {
      teardown();
      setStatus(next);
    };
    const onMessage = (event: MessageEvent): void => {
      if (event.source !== frame.contentWindow || event.origin !== 'null') return;
      const msg = parseSandboxMessage(event.data);
      if (!msg) return;
      if (msg.type === 'ready' && !sent) {
        sent = true;
        const copy = decoded.payload.bytes.slice();
        frame.contentWindow?.postMessage({ channel: SANDBOX_CHANNEL, type: 'load', bytes: copy.buffer }, '*', [copy.buffer]);
      } else if (msg.type === 'status') {
        if (msg.status === 'playing') {
          settled = true;
          clearTimeout(timer);
          setStatus('playing');
        } else {
          fail(msg.status);
        }
      }
    };
    // No verdict in time: before "ready" the player never started; after it, the movie did not load.
    const timer = setTimeout(() => {
      if (!settled) fail(sent ? 'error' : 'unavailable');
    }, READY_TIMEOUT_MS);

    function teardown(): void {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      frame.remove();
      teardownRef.current = null;
    }

    window.addEventListener('message', onMessage);
    host.replaceChildren(frame);
    teardownRef.current = teardown;
  };

  const { payload } = decoded;
  const corrupt = payload.bodyStatus === 'corrupt';
  const failed = status === 'unavailable' || status === 'error';
  const stage = payload.frameSize
    ? {
        width: (payload.frameSize.xMax - payload.frameSize.xMin) / 20,
        height: (payload.frameSize.yMax - payload.frameSize.yMin) / 20,
      }
    : null;
  const aspect = stage && stage.width > 0 && stage.height > 0 ? `${stage.width} / ${stage.height}` : '4 / 3';

  return (
    <div className="flex w-full flex-col gap-4">
      <p className="text-xs text-muted">
        {stage ? `Stage ${stage.width} × ${stage.height}` : 'Stage size unknown'} · SWF version {payload.version}
      </p>

      {corrupt ? null : (
        <div
          className="relative w-full max-w-[760px] overflow-hidden border border-grave bg-surface"
          style={{ aspectRatio: aspect, maxHeight: '70vh' }}
        >
          <div ref={hostRef} className="absolute inset-0" />
          {status === 'idle' || failed ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-bg/80 p-6 text-center">
              <button type="button" onClick={play} className="btn btn-ember min-h-[56px] px-8 text-[15px]">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                  <path d="M3 1l12 7-12 7z" />
                </svg>
                {failed ? 'Try the player again' : 'Click to reanimate'}
              </button>
              <p className="max-w-[360px] text-xs text-ash">A click starts the movie, which also satisfies browser autoplay rules.</p>
            </div>
          ) : null}
        </div>
      )}

      {corrupt || failed ? (
        // A corrupt body never offers the player, so Ruffle is never loaded for this file.
        <div className="flex max-w-[760px] items-start gap-3 border border-ember px-4 py-3.5">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="var(--ember)" strokeWidth="2" aria-hidden="true" className="mt-0.5 flex-none">
            <path d="M10 2l9 16H1z" />
            <path d="M10 8v5M10 15v1" />
          </svg>
          <p role="alert" className="text-[13px]">
            {corrupt
              ? payload.signature === 'FWS'
                ? FLASH_MESSAGES.corruptFws
                : FLASH_MESSAGES.corruptCws
              : status === 'unavailable'
                ? FLASH_MESSAGES.unavailable
                : FLASH_MESSAGES.error}
          </p>
        </div>
      ) : null}

      <p role="status" aria-live="polite" className="text-xs text-ash">
        {status === 'loading' ? FLASH_MESSAGES.loading : null}
        {status === 'playing' ? FLASH_MESSAGES.playing : null}
      </p>
    </div>
  );
}

export default FlashView;
