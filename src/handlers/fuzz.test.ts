/**
 * @file        src/handlers/fuzz.test.ts
 * @purpose     Fuzz-lite tests (security contract rule 5): every parser gets at least 1,000 seeded
 *              mutations per fixture (bit flips, truncation, length-field edits). Each run must either
 *              decode or throw RevenantError, and must finish within the time budget.
 * @covers      decode entry points of every handler; tracker uses parseMod (the renderer is bounded
 *              by its own caps and is exercised by a smaller full-decode pass).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RevenantError } from '../core/types.ts';
import type { DecodeContext } from '../core/types.ts';
import { decodeAnsi } from './ansi/decode.ts';
import { decodeImage } from './images/decode.ts';
import { decodeSpreadsheet } from './spreadsheet/decode.ts';
import { decodeSwf } from './flash/decode.ts';
import { decodeMod, parseMod } from './tracker/decode.ts';

const RUNS = 1000;
const PER_RUN_BUDGET_MS = 2000;

/** Deterministic PRNG (mulberry32) so failures reproduce from the printed seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One mutation: bit flips, truncation, or a random/extreme value written over a header field. */
function mutate(src: Uint8Array, rand: () => number): Uint8Array {
  const kind = Math.floor(rand() * 3);
  if (kind === 1) return src.slice(0, Math.floor(rand() * src.length));
  const out = src.slice();
  if (out.length === 0) return out;
  if (kind === 0) {
    const flips = 1 + Math.floor(rand() * 8);
    for (let i = 0; i < flips; i += 1) {
      const at = Math.floor(rand() * out.length);
      out[at] = (out[at] ?? 0) ^ (1 << Math.floor(rand() * 8));
    }
    return out;
  }
  // Length-field edit: headers and trailers hold the sizes, so aim at the first/last 128 bytes.
  const width = rand() < 0.5 ? 2 : 4;
  const nearEnd = rand() < 0.3;
  const span = Math.min(128, out.length);
  const at = nearEnd ? out.length - span + Math.floor(rand() * span) : Math.floor(rand() * span);
  const extremes = [0, 1, 0xff, 0xffff, 0x7fffffff, 0xffffffff];
  const value = rand() < 0.5 ? extremes[Math.floor(rand() * extremes.length)]! : Math.floor(rand() * 0xffffffff);
  for (let b = 0; b < width && at + b < out.length; b += 1) out[at + b] = (value >>> (8 * b)) & 0xff;
  return out;
}

const ctx = (name: string): DecodeContext => ({ signal: new AbortController().signal, progress: () => {}, filename: name });
const fixture = (path: string): Uint8Array => new Uint8Array(readFileSync(resolve(process.cwd(), 'fixtures', path)));

const TARGETS: { name: string; files: string[]; run: (b: Uint8Array, n: string) => Promise<unknown> }[] = [
  { name: 'ansi', files: ['ansi/bbs-art.ans', 'ansi/dialup-menu.ans'], run: (b, n) => decodeAnsi(b, ctx(n)) },
  {
    name: 'images',
    files: ['images/bones-8bit.pcx', 'images/bones-4bit.pcx', 'images/bones-raw.tga', 'images/bones-rle.tga', 'images/bones-paletted.tga'],
    run: (b, n) => decodeImage(b, ctx(n)),
  },
  {
    name: 'spreadsheet',
    files: ['spreadsheet/vendors.slk', 'spreadsheet/vendors.dbf', 'spreadsheet/dos-names.dbf'],
    run: (b, n) => decodeSpreadsheet(b, ctx(n)),
  },
  { name: 'flash', files: ['flash/hello-fws.swf', 'flash/hello-cws.swf', 'flash/corrupt-cws.swf', 'flash/purple-stage.swf'], run: (b, n) => decodeSwf(b, ctx(n)) },
  { name: 'tracker parser', files: ['tracker/jingle.mod', 'tracker/greetings.mod'], run: async (b) => parseMod(b) },
];

async function fuzz(run: (b: Uint8Array) => Promise<unknown>, src: Uint8Array, seed: number, runs: number): Promise<void> {
  const rand = rng(seed);
  for (let i = 0; i < runs; i += 1) {
    const input = mutate(src, rand);
    const started = performance.now();
    try {
      await run(input);
    } catch (err) {
      if (!(err instanceof RevenantError)) {
        throw new Error(`run ${i} (seed ${seed}) threw ${String((err as Error)?.name)}: ${String((err as Error)?.message)}`);
      }
    }
    const elapsed = performance.now() - started;
    if (elapsed > PER_RUN_BUDGET_MS) throw new Error(`run ${i} (seed ${seed}) took ${Math.round(elapsed)} ms`);
  }
}

describe('fuzz-lite (security contract rule 5)', () => {
  for (const target of TARGETS) {
    for (const [index, file] of target.files.entries()) {
      it(`${target.name}: ${RUNS} mutations of ${file} throw only RevenantError within budget`, async () => {
        const src = fixture(file);
        await expect(fuzz((b) => target.run(b, file), src, 0x5eed + index * 7919, RUNS)).resolves.toBeUndefined();
      }, 120_000);
    }
  }

  it('tracker full decode: 40 mutations per fixture render or throw RevenantError within budget', async () => {
    for (const [index, file] of ['tracker/jingle.mod', 'tracker/greetings.mod'].entries()) {
      await fuzz((b) => decodeMod(b, ctx(file)), fixture(file), 0xa11 + index, 40);
    }
  }, 240_000);

  it('flash: a CWS header declaring 4 GB is checked without allocating or inflating 4 GB', async () => {
    const cws = fixture('flash/hello-cws.swf').slice();
    cws[4] = 0xff;
    cws[5] = 0xff;
    cws[6] = 0xff;
    cws[7] = 0xff;
    const started = performance.now();
    const decoded = await decodeSwf(cws, ctx('big.swf'));
    expect(decoded.payload.uncompressedLength).toBe(0xffffffff);
    // The zlib stream itself is intact; it just ends long before the declared length.
    expect(decoded.payload.bodyStatus).toBe('ok');
    expect(decoded.losses.some((l) => l.includes('header declares'))).toBe(true);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
