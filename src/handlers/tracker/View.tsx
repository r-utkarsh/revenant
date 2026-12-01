/**
 * @file        src/handlers/tracker/View.tsx
 * @purpose     Tracker View: metadata, sample-name scroller, static pattern summary and WAV playback
 *              via Web Audio (user-initiated). Shows the greeting/sample names as a scroller.
 * @layer       handler (React for DOM view only; decode stays pure)
 * @keyFunctions
 *   - TrackerView(props): ReactElement
 * @invariants  Audio only plays after a user click; no network, no file I/O.
 * @security    Sample names are rendered as plain text; no HTML injection.
 * @tests       src/handlers/tracker/View.test.tsx
 * @spec        handler-tracker spec (REQ-TR-4), blueprint §8.3
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { TrackerModule } from './decode.ts';

export interface TrackerViewProps {
  decoded: Decoded<TrackerModule>;
  format: FormatInfo;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function TrackerView({ decoded }: TrackerViewProps): React.ReactElement {
  const mod = decoded.payload;
  const [playing, setPlaying] = useState(false);
  const [offset, setOffset] = useState(0);
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const startedAtRef = useRef(0);
  const offsetRef = useRef(0);

  const sampleNames = useMemo(
    () => mod.samples.filter((s) => s.name.length > 0).map((s) => s.name),
    [mod.samples],
  );

  const stop = useCallback(() => {
    const src = sourceRef.current;
    if (src) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
      src.disconnect();
      sourceRef.current = null;
    }
    setPlaying(false);
  }, []);

  useEffect(() => {
    return () => {
      stop();
      const ctx = ctxRef.current;
      if (ctx) {
        void ctx.close().catch(() => {});
      }
    };
  }, [stop]);

  const play = useCallback(async () => {
    if (typeof AudioContext === 'undefined') {
      return;
    }
    let ctx = ctxRef.current;
    if (!ctx) {
      ctx = new AudioContext();
      ctxRef.current = ctx;
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    // Decode the rendered WAV into an AudioBuffer.
    const wavCopy = mod.wav.slice().buffer;
    const buffer = await ctx.decodeAudioData(wavCopy);
    stop();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    const startOffset = Math.min(offsetRef.current, buffer.duration);
    source.start(0, startOffset);
    startedAtRef.current = ctx.currentTime - startOffset;
    source.onended = () => {
      if (sourceRef.current === source) {
        setPlaying(false);
      }
    };
    sourceRef.current = source;
    setPlaying(true);
  }, [mod.wav, stop]);

  const toggle = useCallback(() => {
    if (playing) {
      const ctx = ctxRef.current;
      if (ctx) {
        offsetRef.current = Math.max(0, ctx.currentTime - startedAtRef.current);
        setOffset(offsetRef.current);
      }
      stop();
    } else {
      void play();
    }
  }, [play, playing, stop]);

  return (
    <div className="flex w-full flex-col gap-4 font-mono text-sm text-bone">
      <div className="grid grid-cols-2 gap-2 border border-grave p-3 md:grid-cols-4">
        <div><span className="block text-xs text-grave">Title</span>{mod.title || '(untitled)'}</div>
        <div><span className="block text-xs text-grave">Channels</span>{mod.channels}</div>
        <div><span className="block text-xs text-grave">Patterns</span>{mod.patternCount}</div>
        <div><span className="block text-xs text-grave">Duration</span>{formatDuration(mod.durationSeconds)}</div>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          className="rounded-none border border-phosphor px-4 py-2 text-phosphor hover:bg-phosphor hover:text-bg focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
          aria-label={playing ? 'Pause module' : 'Play module'}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        <span className="text-xs text-grave">
          {formatDuration(playing ? 0 : offset)} / {formatDuration(mod.durationSeconds)}
        </span>
      </div>

      <div className="border border-grave p-3">
        <div className="mb-2 text-xs uppercase tracking-wide text-grave">Sample names</div>
        {sampleNames.length === 0 ? (
          <div className="text-grave">No named samples.</div>
        ) : (
          <ul className="max-h-40 overflow-auto">
            {sampleNames.map((name, i) => (
              <li key={`${i}-${name}`} className="border-b border-grave/30 py-1 last:border-b-0">
                {name}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default TrackerView;
