/**
 * @file        src/handlers/tracker/decode.ts
 * @purpose     Decodes ProTracker MOD modules (M.K. family): parses header/patterns, exposes metadata
 *              and sample names, and renders an offline 16-bit mono WAV.
 * @layer       handlers/tracker (pure: no I/O, honours ctx.signal, never swallows errors)
 * @keyFunctions
 *   - decodeMod(bytes, ctx): Promise<Decoded<TrackerModule>>
 * @invariants  Rendered WAV is a valid RIFF/WAVE PCM16 mono file; duration is derived from the order
 *              list and speed/tempo; abort is checked between rows; malformed layout throws CORRUPT.
 * @security    All offsets/lengths bounds-checked before reads; render capped at 10 minutes and 64M
 *              output samples; no network, no global state.
 * @tests       src/handlers/tracker/decode.test.ts
 * @spec        handler-tracker spec (REQ-TR-4), blueprint §8.3
 */

import type { DecodeContext, Decoded } from '../../core/types.ts';
import { RevenantError } from '../../core/types.ts';
import { encodeWavPcm16Mono } from './wav.ts';

export interface TrackerSample {
  name: string;
  length: number;
}

export interface TrackerModule {
  title: string;
  channels: number;
  patternCount: number;
  orderCount: number;
  durationSeconds: number;
  samples: TrackerSample[];
  wav: Uint8Array;
  /** Order list as played (first orderCount entries): pattern index per song position. */
  orders: number[];
  /** Pattern cells as stored in the file, 4 bytes per cell, row-major: pattern, row (64), channel. */
  patternData: Uint8Array;
}

const TAG_OFFSET = 1080;
const SAMPLE_RATE = 22050;
const MAX_RENDER_SECONDS = 10 * 60;
const AMIGA_CLOCK = 3546895;

const TAG_CHANNELS: Record<string, number> = {
  'M.K.': 4,
  'M!K!': 4,
  '4CHN': 4,
  '6CHN': 6,
  '8CHN': 8,
  FLT4: 4,
  FLT8: 8,
};


interface SampleInfo {
  name: string;
  length: number;
  finetune: number;
  volume: number;
  loopStart: number;
  loopLength: number;
  data: Int8Array;
}

interface NoteCell {
  sample: number;
  period: number;
  effect: number;
  param: number;
}

function checkAbort(ctx: DecodeContext): void {
  if (ctx.signal.aborted) {
    throw new RevenantError('ABORTED', 'decode aborted');
  }
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i += 1) {
    const b = bytes[offset + i] ?? 0;
    if (b === 0) {
      break;
    }
    out += b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : ' ';
  }
  return out.trimEnd();
}

function u16be(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

/** Effects the renderer applies: 3 and 5 (portamento), A (volume slide), B, C, D and F. */
const IMPLEMENTED_EFFECTS = new Set([0x3, 0x5, 0xa, 0xb, 0xc, 0xd, 0xf]);

/** Yields to the event loop so a worker can receive its abort message mid-render. */
const yieldToEventLoop = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Parses the MOD layout without rendering audio. Exported for fuzz tests. */
export function parseMod(bytes: Uint8Array): {
  title: string;
  channels: number;
  songLength: number;
  orders: number[];
  samples: SampleInfo[];
  patterns: NoteCell[][][];
  patternData: Uint8Array;
} {
  if (bytes.length < 1084) {
    throw new RevenantError('CORRUPT', 'MOD file too small');
  }

  const tag = readAscii(bytes, TAG_OFFSET, 4);
  const channels = TAG_CHANNELS[tag];
  if (channels === undefined) {
    throw new RevenantError('CORRUPT', `unsupported MOD tag "${tag}"`);
  }

  const title = readAscii(bytes, 0, 20).trim();
  const samples: SampleInfo[] = [];
  for (let i = 0; i < 31; i += 1) {
    const off = 20 + i * 30;
    const name = readAscii(bytes, off, 22).trim();
    const length = u16be(bytes, off + 22) * 2;
    const finetune = bytes[off + 24] ?? 0;
    const volume = clamp(bytes[off + 25] ?? 64, 0, 64);
    const loopStart = u16be(bytes, off + 26) * 2;
    const loopLength = u16be(bytes, off + 28) * 2;
    samples.push({ name, length, finetune, volume, loopStart, loopLength, data: new Int8Array(0) });
  }

  const songLength = clamp(bytes[950] ?? 1, 1, 128);
  const orders = Array.from(bytes.subarray(952, 952 + 128)).slice(0, 128);
  // ProTracker stores every pattern referenced by any of the 128 order slots, not only the
  // first songLength, so sample data starts after the highest pattern in the whole table.
  const patternCount = Math.max(0, ...orders) + 1;
  const patternBytes = patternCount * 64 * channels * 4;
  const patternStart = 1084;
  if (patternStart + patternBytes > bytes.length) {
    throw new RevenantError('CORRUPT', 'MOD pattern data truncated');
  }

  const patterns: NoteCell[][][] = [];
  for (let p = 0; p < patternCount; p += 1) {
    const rows: NoteCell[][] = [];
    for (let row = 0; row < 64; row += 1) {
      const cells: NoteCell[] = [];
      for (let ch = 0; ch < channels; ch += 1) {
        const off = patternStart + (p * 64 * channels + row * channels + ch) * 4;
        const b0 = bytes[off] ?? 0;
        const b1 = bytes[off + 1] ?? 0;
        const b2 = bytes[off + 2] ?? 0;
        const b3 = bytes[off + 3] ?? 0;
        cells.push({
          sample: (b0 & 0xf0) | ((b2 & 0xf0) >> 4),
          period: ((b0 & 0x0f) << 8) | b1,
          effect: b2 & 0x0f,
          param: b3,
        });
      }
      rows.push(cells);
    }
    patterns.push(rows);
  }

  let sampleOffset = patternStart + patternBytes;
  for (const sample of samples) {
    if (sample.length === 0) {
      continue;
    }
    if (sampleOffset + sample.length > bytes.length) {
      throw new RevenantError('CORRUPT', 'MOD sample data truncated');
    }
    const signed = new Int8Array(sample.length);
    for (let i = 0; i < sample.length; i += 1) {
      const b = bytes[sampleOffset + i] ?? 0;
      signed[i] = b >= 128 ? b - 256 : b;
    }
    sample.data = signed;
    sampleOffset += sample.length;
  }

  // A copy of the pattern bytes for the static pattern view (at most 128 x 64 x 8 x 4 = 256 KiB).
  const patternData = bytes.slice(patternStart, patternStart + patternBytes);
  return { title, channels, songLength, orders, samples, patterns, patternData };
}

interface ChannelState {
  sample: SampleInfo | null;
  period: number;
  volume: number;
  pos: number;
  step: number;
  effect: number;
  param: number;
  portamentoTarget: number;
  portamentoSpeed: number;
}

function makeChannels(count: number): ChannelState[] {
  return Array.from({ length: count }, () => ({
    sample: null,
    period: 0,
    volume: 64,
    pos: 0,
    step: 0,
    effect: 0,
    param: 0,
    portamentoTarget: 0,
    portamentoSpeed: 0,
  }));
}

export async function decodeMod(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<TrackerModule>> {
  checkAbort(ctx);
  const mod = parseMod(bytes);
  const channels = makeChannels(mod.channels);
  let speed = 6;
  let bpm = 125;
  let orderIndex = 0;
  let rowIndex = 0;
  let tick = 0;
  let samplesPerTick = Math.floor((SAMPLE_RATE * 2.5) / bpm);
  let sampleCounter = 0;

  const maxSamples = SAMPLE_RATE * MAX_RENDER_SECONDS;
  // Typed buffer grown by doubling: a number[] of 13M samples costs ~100 MB, this costs 2 bytes each.
  let pcm = new Int16Array(Math.min(maxSamples, SAMPLE_RATE * 30));
  let pcmLength = 0;
  let rowsRendered = 0;
  const maxRows = mod.songLength * 64 * 4; // generous safety cap

  const applyRow = (): { jumpPos?: number; jumpRow?: number; breakRow?: number } => {
    const patternIndex = mod.orders[orderIndex] ?? 0;
    const pattern = mod.patterns[patternIndex] ?? mod.patterns[0];
    const row = pattern?.[rowIndex];
    const control: { jumpPos?: number; jumpRow?: number; breakRow?: number } = {};
    if (!row) {
      return control;
    }

    for (let c = 0; c < mod.channels; c += 1) {
      const cell = row[c];
      const st = channels[c]!;
      if (!cell) {
        continue;
      }
      if (cell.sample > 0 && cell.sample <= mod.samples.length) {
        const sample = mod.samples[cell.sample - 1]!;
        st.sample = sample;
        st.volume = sample.volume;
        if (cell.effect !== 3 && cell.effect !== 5) {
          st.pos = 0;
        }
      }
      if (cell.period > 0) {
        if (cell.effect === 3 || cell.effect === 5) {
          st.portamentoTarget = cell.period;
          if ((cell.param & 0xf0) !== 0 || (cell.param & 0x0f) !== 0) {
            st.portamentoSpeed = cell.param;
          }
        } else {
          st.period = cell.period;
          st.step = AMIGA_CLOCK / (cell.period * SAMPLE_RATE);
          if (cell.sample > 0) {
            st.pos = 0;
          }
        }
      }
      st.effect = cell.effect;
      st.param = cell.param;

      switch (cell.effect) {
        case 0xc:
          st.volume = clamp(cell.param, 0, 64);
          break;
        case 0xf:
          if (cell.param < 0x20) {
            speed = Math.max(1, cell.param);
          } else {
            bpm = Math.max(32, cell.param);
            samplesPerTick = Math.floor((SAMPLE_RATE * 2.5) / bpm);
          }
          break;
        case 0xb:
          control.jumpPos = clamp(cell.param, 0, mod.songLength - 1);
          break;
        case 0xd: {
          const hi = Math.floor(cell.param / 16);
          const lo = cell.param % 16;
          control.breakRow = clamp(hi * 10 + lo, 0, 63);
          break;
        }
        default:
          break;
      }
    }
    return control;
  };

  const applyTick = (): void => {
    for (const st of channels) {
      const x = (st.param >> 4) & 0x0f;
      const y = st.param & 0x0f;
      switch (st.effect) {
        case 0xa:
          st.volume = clamp(st.volume + (x !== 0 ? x : -y), 0, 64);
          break;
        case 0x3:
        case 0x5: {
          if (st.portamentoTarget > 0 && st.period > 0) {
            if (st.period < st.portamentoTarget) {
              st.period = Math.min(st.portamentoTarget, st.period + st.portamentoSpeed);
            } else if (st.period > st.portamentoTarget) {
              st.period = Math.max(st.portamentoTarget, st.period - st.portamentoSpeed);
            }
            st.step = AMIGA_CLOCK / (st.period * SAMPLE_RATE);
          }
          if (st.effect === 0x5) {
            st.volume = clamp(st.volume + (x !== 0 ? x : -y), 0, 64);
          }
          break;
        }
        default:
          break;
      }
    }
  };

  let control = applyRow();
  while (pcmLength < maxSamples && rowsRendered < maxRows) {
    if (sampleCounter <= 0) {
      if (tick === 0) {
        // Once per row (not per output sample): abort check, yield and progress.
        if (rowsRendered % 16 === 0) {
          checkAbort(ctx);
          if (rowsRendered % 256 === 0 && rowsRendered > 0) await yieldToEventLoop();
          checkAbort(ctx);
          ctx.progress(Math.min(0.99, orderIndex / Math.max(1, mod.songLength)), `row ${rowsRendered}`);
        }
        control = applyRow();
      } else {
        applyTick();
      }
      samplesPerTick = Math.max(1, Math.floor((SAMPLE_RATE * 2.5) / bpm));
      sampleCounter = samplesPerTick;
    }

    // Mix one output sample.
    let mixed = 0;
    for (const st of channels) {
      if (!st.sample || st.period <= 0 || st.step <= 0) {
        continue;
      }
      const s = st.sample;
      const looped = s.loopLength > 2 && s.loopStart < s.data.length;
      // A looped sample wraps at loopStart + loopLength, not at the end of the sample data.
      const end = looped ? Math.min(s.data.length, s.loopStart + s.loopLength) : s.data.length;
      const loopSpan = Math.max(1, end - s.loopStart);
      if (Math.floor(st.pos) >= end) {
        if (looped) {
          st.pos = s.loopStart + ((st.pos - end) % loopSpan);
        } else {
          st.step = 0;
          continue;
        }
      }
      const sampleVal = s.data[Math.floor(st.pos)] ?? 0;
      mixed += (sampleVal * st.volume) / 64;
      st.pos += st.step;
      if (st.pos >= end) {
        if (looped) {
          st.pos = s.loopStart + ((st.pos - end) % loopSpan);
        } else {
          st.step = 0;
        }
      }
    }
    if (pcmLength === pcm.length) {
      const grown = new Int16Array(Math.min(maxSamples, pcm.length * 2));
      grown.set(pcm);
      pcm = grown;
    }
    pcm[pcmLength] = clamp(Math.round(mixed * 256), -32768, 32767);
    pcmLength += 1;

    sampleCounter -= 1;
    if (sampleCounter <= 0) {
      tick += 1;
      if (tick >= speed) {
        tick = 0;
        rowsRendered += 1;
        let nextOrder = orderIndex;
        let nextRow = rowIndex + 1;
        if (control.breakRow !== undefined) {
          nextRow = control.breakRow;
          nextOrder = orderIndex + 1;
        }
        if (control.jumpPos !== undefined) {
          nextOrder = control.jumpPos;
          nextRow = control.breakRow ?? 0;
        }
        if (nextRow >= 64) {
          nextRow = 0;
          if (control.jumpPos === undefined) {
            nextOrder += 1;
          }
        }
        if (nextOrder >= mod.songLength) {
          break;
        }
        orderIndex = nextOrder;
        rowIndex = nextRow;
      }
    }
  }

  ctx.progress(1, `rendered ${rowsRendered} rows`);

  const wav = encodeWavPcm16Mono(pcm.subarray(0, pcmLength), SAMPLE_RATE);
  const durationSeconds = pcmLength / SAMPLE_RATE;
  const sampleMeta: TrackerSample[] = mod.samples
    .filter((s) => s.length > 0 || s.name.length > 0)
    .map((s) => ({ name: s.name, length: s.length }));

  const losses: string[] = [];
  if (durationSeconds >= MAX_RENDER_SECONDS) {
    losses.push(`render capped at ${MAX_RENDER_SECONDS} seconds`);
  }
  // Honest fidelity: name what this renderer does not implement when the song actually uses it.
  const used = new Set<number>();
  for (const pattern of mod.patterns) {
    for (const row of pattern) {
      for (const cell of row) {
        if (cell.effect !== 0 || cell.param !== 0) used.add(cell.effect);
      }
    }
  }
  const unimplemented = [...used].filter((e) => !IMPLEMENTED_EFFECTS.has(e)).sort((a, b) => a - b);
  if (unimplemented.length > 0) {
    losses.push(`effects not rendered: ${unimplemented.map((e) => e.toString(16).toUpperCase()).join(', ')}`);
  }
  if (mod.samples.some((s) => s.length > 0 && (s.finetune & 0x0f) !== 0)) {
    losses.push('sample finetune is ignored, so some notes are slightly off pitch');
  }

  return {
    payload: {
      title: mod.title,
      channels: mod.channels,
      patternCount: mod.patterns.length,
      orderCount: mod.songLength,
      durationSeconds,
      samples: sampleMeta,
      wav,
      orders: mod.orders.slice(0, mod.songLength),
      patternData: mod.patternData,
    },
    facts: {
      title: mod.title || '(untitled)',
      channels: mod.channels,
      patterns: mod.patterns.length,
      orders: mod.songLength,
      durationSeconds: Number(durationSeconds.toFixed(2)),
      sampleCount: sampleMeta.length,
    },
    fidelity: losses.length === 0 ? 'full' : 'partial',
    losses,
  };
}
