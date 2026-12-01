/**
 * @file        src/handlers/tracker/View.tsx
 * @purpose     Tracker View: metadata, sample-name scroller, static pattern view (per song position) and WAV playback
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
import { patternRows } from './patterns.ts';

function PlayIcon(): React.ReactElement {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M3 1l12 7-12 7z" />
    </svg>
  );
}

function PauseIcon(): React.ReactElement {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
      <rect x="2" y="1" width="3.5" height="12" />
      <rect x="8.5" y="1" width="3.5" height="12" />
    </svg>
  );
}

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
      if (offsetRef.current >= mod.durationSeconds) offsetRef.current = 0;
      void play();
    }
  }, [mod.durationSeconds, play, playing, stop]);

  // While playing, read the position from the audio clock four times a second.
  useEffect(() => {
    if (!playing) return undefined;
    const id = setInterval(() => {
      const ctx = ctxRef.current;
      if (ctx) setOffset(Math.min(mod.durationSeconds, Math.max(0, ctx.currentTime - startedAtRef.current)));
    }, 250);
    return () => clearInterval(id);
  }, [playing, mod.durationSeconds]);

  const pct = mod.durationSeconds > 0 ? Math.min(100, Math.round((offset / mod.durationSeconds) * 100)) : 0;

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="panel flex flex-wrap items-center gap-4 border-spectral px-5 py-4">
        <button
          type="button"
          onClick={toggle}
          className="btn btn-spectral min-w-[132px]"
          aria-label={playing ? 'Pause module' : 'Play module'}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
          {playing ? 'Pause' : 'Play'}
        </button>
        <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1.5">
          <div
            className="meter h-2"
            role="progressbar"
            aria-label="Playback position"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i style={{ width: `${pct}%`, background: 'var(--spectral)' }} />
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 text-xs text-ash">
            <span className="whitespace-nowrap">
              {formatDuration(offset)} / {formatDuration(mod.durationSeconds)}
            </span>
            <span>Audio starts only on your click</span>
          </div>
        </div>
      </div>

      <div className="panel overflow-x-auto py-3" aria-label="Sample names">
        <p className="term whitespace-nowrap px-5 text-[26px] text-spectral-soft">
          {sampleNames.length === 0 ? 'No named samples.' : `★ ${sampleNames.join(' ★ ')} ★`}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-px border border-grave bg-grave sm:grid-cols-4">
        {[
          ['Title', mod.title || '(untitled)'],
          ['Channels', String(mod.channels)],
          ['Patterns', String(mod.patternCount)],
          ['Duration', formatDuration(mod.durationSeconds)],
        ].map(([label, value]) => (
          <div key={label} className="bg-surface px-4 py-3">
            <span className="lbl block">{label}</span>
            <span className="[overflow-wrap:anywhere]">{value}</span>
          </div>
        ))}
      </div>

      <PatternView mod={mod} />
    </div>
  );
}

/**
 * Static pattern dump: pick a song position, see that pattern's 64 rows. It does not follow playback
 * (that needs row timing from the renderer); the label says so.
 */
function PatternView({ mod }: { mod: TrackerModule }): React.ReactElement {
  const [position, setPosition] = useState(0);
  const orders = mod.orders.length > 0 ? mod.orders : [0];
  const patternIndex = orders[Math.min(position, orders.length - 1)] ?? 0;
  const rows = useMemo(() => patternRows(mod, patternIndex), [mod, patternIndex]);

  return (
    <section aria-label="Patterns" className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="lbl">Pattern view · static</h3>
        <span className="text-xs text-muted">Does not follow playback. Pick a song position.</span>
      </div>
      <div role="group" aria-label="Song position" className="flex flex-wrap gap-1.5">
        {orders.map((pattern, index) => (
          <button
            key={index}
            type="button"
            className="toggle min-w-[44px] px-2"
            aria-pressed={index === position}
            aria-label={`Position ${index}, pattern ${pattern}`}
            onClick={() => setPosition(index)}
          >
            {String(index).padStart(2, '0')}:{String(pattern).padStart(2, '0')}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="text-[13px] text-ash">Pattern {patternIndex} is not in the file.</p>
      ) : (
        <div
          tabIndex={0}
          aria-label={`Pattern ${patternIndex}, 64 rows by ${mod.channels} channels`}
          className="term max-h-[360px] overflow-auto border border-grave bg-black px-3 py-2 text-[18px] leading-[1.15] text-spectral-soft"
        >
          <table className="border-collapse">
            <thead>
              <tr className="text-muted">
                <th scope="col" className="pr-3 text-right font-normal">
                  Row
                </th>
                {Array.from({ length: mod.channels }, (_, ch) => (
                  <th key={ch} scope="col" className="px-2 text-left font-normal">
                    Ch {ch + 1}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((cells, row) => (
                <tr key={row} className={row % 16 === 0 ? 'text-bone' : undefined}>
                  <th scope="row" className="pr-3 text-right font-normal text-muted">
                    {String(row).padStart(2, '0')}
                  </th>
                  {cells.map((cell, ch) => (
                    <td key={ch} className="whitespace-pre px-2">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default TrackerView;
