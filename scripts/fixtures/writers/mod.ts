/**
 * @file        scripts/fixtures/writers/mod.ts
 * @purpose     ProTracker MOD fixtures: 31-sample 4-channel modules with the 'M.K.'
 *              signature at offset 1080, real pattern data and 8-bit sample data.
 * @layer       dev tooling
 * @reference   MOD: title(20) + 31*30 sample headers + songLength(1) + restart(1)
 *              + 128-byte order table + 'M.K.' + patterns (64 rows x 4 ch x 4 bytes)
 *              + sample data. Cell: ((sample&0xF0)|period>>8, period, (sample&0x0F)<<4|fx, param).
 */

import { assert, concatBytes, fixedAscii, u16be, u8 } from '../lib.ts';
import type { GeneratedFixture } from '../lib.ts';

const SAMPLE_COUNT = 31;
const CHANNELS = 4;
const ROWS = 64;
const PATTERN_BYTES = ROWS * CHANNELS * 4;
const MOD_SIGNATURE = 'M.K.';

/** ProTracker period table, octaves 2 and 3. */
const PERIODS = {
  C2: 428, Cs2: 404, D2: 381, Ds2: 360, E2: 339, F2: 320, Fs2: 302,
  G2: 285, Gs2: 269, A2: 254, As2: 240, B2: 226,
  C3: 214, Cs3: 202, D3: 190, Ds3: 180, E3: 170,
} as const;

interface SampleSpec {
  name: string;
  /** Bytes of 8-bit signed PCM. Must be even; stored as words. */
  data: Uint8Array;
  volume: number;
  finetune?: number;
}

interface NoteSpec {
  row: number;
  channel: number;
  period: number;
  sample: number;
  effect?: number;
  parameter?: number;
}

/** Square-wave sample: `cycleLength` samples per cycle, looped. */
function squareWave(samples: number, cycleLength: number, amplitude: number): Uint8Array {
  assert(samples % 2 === 0, 'sample length must be even (stored in words)');
  const out = new Uint8Array(samples);
  for (let i = 0; i < samples; i++) {
    const phase = (i % cycleLength) / cycleLength;
    out[i] = (phase < 0.5 ? amplitude : -amplitude) & 0xff;
  }
  return out;
}

function sampleHeader(spec: SampleSpec): Uint8Array {
  const words = spec.data.length / 2;
  return concatBytes(
    fixedAscii(spec.name, 22, 0),
    u16be(words),
    u8(spec.finetune ?? 0),
    u8(spec.volume),
    u16be(0), // loop start, in words
    u16be(Math.max(1, words)), // loop length, in words (1 = no loop)
  );
}

function patternWithNotes(notes: NoteSpec[]): Uint8Array {
  const pattern = new Uint8Array(PATTERN_BYTES);
  for (const note of notes) {
    assert(note.row >= 0 && note.row < ROWS, `row out of range: ${note.row}`);
    assert(note.channel >= 0 && note.channel < CHANNELS, `channel out of range: ${note.channel}`);
    assert(note.sample >= 0 && note.sample <= SAMPLE_COUNT, `sample out of range: ${note.sample}`);
    assert(note.period >= 0 && note.period < 0x1000, `period out of range: ${note.period}`);
    const offset = (note.row * CHANNELS + note.channel) * 4;
    const effect = note.effect ?? 0;
    pattern[offset] = (note.sample & 0xf0) | ((note.period >> 8) & 0x0f);
    pattern[offset + 1] = note.period & 0xff;
    pattern[offset + 2] = ((note.sample & 0x0f) << 4) | (effect & 0x0f);
    pattern[offset + 3] = note.parameter ?? 0;
  }
  return pattern;
}

export interface ModOptions {
  title: string;
  samples: SampleSpec[];
  patterns: Uint8Array[];
  /** Order table; each entry must index into `patterns`. */
  orders: number[];
}

export function buildMod(options: ModOptions): Uint8Array {
  assert(options.title.length <= 20, 'MOD title is at most 20 characters');
  assert(options.samples.length <= SAMPLE_COUNT, `MOD supports at most ${SAMPLE_COUNT} samples`);
  assert(options.patterns.length >= 1 && options.patterns.length <= 128, 'MOD needs 1-128 patterns');
  assert(options.orders.length >= 1 && options.orders.length <= 128, 'MOD needs 1-128 orders');
  for (const order of options.orders) {
    assert(order < options.patterns.length, `order ${order} has no pattern`);
  }
  for (const pattern of options.patterns) {
    assert(pattern.length === PATTERN_BYTES, 'pattern must be 64 rows x 4 channels x 4 bytes');
  }

  const sampleHeaders: Uint8Array[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    sampleHeaders.push(
      sampleHeader(options.samples[i] ?? { name: '', data: new Uint8Array(0), volume: 0 }),
    );
  }

  const orderTable = new Uint8Array(128);
  orderTable.set(options.orders, 0);

  return concatBytes(
    fixedAscii(options.title, 20, 0),
    ...sampleHeaders,
    u8(options.orders.length, 0x7f),
    orderTable,
    fixedAscii(MOD_SIGNATURE, 4, 0),
    ...options.patterns,
    ...options.samples.map((sample) => sample.data),
  );
}

const JINGLE_NOTES: NoteSpec[] = [
  { row: 0, channel: 0, period: PERIODS.C2, sample: 1, effect: 0x0f, parameter: 6 },
  { row: 0, channel: 3, period: 0, sample: 0, effect: 0x0f, parameter: 6 },
  { row: 8, channel: 1, period: PERIODS.E2, sample: 1 },
  { row: 16, channel: 2, period: PERIODS.G2, sample: 1 },
  { row: 24, channel: 3, period: PERIODS.C3, sample: 1 },
  { row: 32, channel: 0, period: PERIODS.G2, sample: 1 },
  { row: 40, channel: 1, period: PERIODS.E2, sample: 1 },
  { row: 48, channel: 2, period: PERIODS.C2, sample: 1, effect: 0x0c, parameter: 0x00 },
  { row: 56, channel: 0, period: PERIODS.C3, sample: 1, effect: 0x0c, parameter: 0x20 },
];

export function buildModFixtures(): GeneratedFixture[] {
  const jingle = buildMod({
    title: 'Revenant Demo Jingle',
    samples: [{ name: 'BASS SQUARE', data: squareWave(1024, 64, 72), volume: 64 }],
    patterns: [patternWithNotes(JINGLE_NOTES)],
    orders: [0],
  });

  const greetings = buildMod({
    title: 'Greetings From 1994',
    samples: [
      { name: 'HI THERE BBS WORLD', data: squareWave(512, 32, 60), volume: 48 },
      { name: 'CALL NODE 1 AT 14400', data: squareWave(512, 16, 40), volume: 32, finetune: 4 },
    ],
    patterns: [
      patternWithNotes([
        { row: 0, channel: 0, period: PERIODS.C2, sample: 1 },
        { row: 4, channel: 1, period: PERIODS.E2, sample: 2 },
        { row: 8, channel: 2, period: PERIODS.G2, sample: 1 },
        { row: 12, channel: 3, period: PERIODS.C3, sample: 2 },
        { row: 16, channel: 0, period: PERIODS.C3, sample: 1 },
        { row: 20, channel: 1, period: PERIODS.G2, sample: 2 },
        { row: 24, channel: 2, period: PERIODS.E2, sample: 1 },
        { row: 28, channel: 3, period: PERIODS.C2, sample: 2 },
      ]),
      patternWithNotes([
        { row: 0, channel: 0, period: PERIODS.A2, sample: 1, effect: 0x0a, parameter: 0x00 },
        { row: 8, channel: 2, period: PERIODS.Cs3, sample: 2 },
        { row: 16, channel: 1, period: PERIODS.E3, sample: 1 },
        { row: 32, channel: 3, period: PERIODS.A2, sample: 2 },
      ]),
    ],
    orders: [0, 1, 0],
  });

  return [
    {
      path: 'fixtures/tracker/jingle.mod',
      formatId: 'mod',
      bytes: jingle,
      notes:
        '31-sample 4-channel ProTracker module: 1 pattern, C-2/E-2/G-2/C-3 notes on a looped ' +
        'square sample, speed 6, M.K. signature at offset 1080.',
    },
    {
      path: 'fixtures/tracker/greetings.mod',
      formatId: 'mod',
      bytes: greetings,
      notes:
        'Two-pattern module whose sample names carry a BBS message (metadata and scroller test); ' +
        '2 samples, 3 orders (0,1,0).',
    },
  ];
}
