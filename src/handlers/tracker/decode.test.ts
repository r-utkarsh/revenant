/**
 * @file        src/handlers/tracker/decode.test.ts
 * @purpose     Tests for MOD decode: metadata extraction, sample names, duration, WAV output, abort
 *              and corrupt rejection.
 * @covers      src/handlers/tracker/decode.ts
 * @spec        handler-tracker spec (REQ-TR-4), blueprint §8.3
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMod } from './decode.ts';
import type { TrackerModule } from './decode.ts';
import type { DecodeContext } from '../../core/types.ts';

const JINGLE = readFileSync(resolve(process.cwd(), 'fixtures/tracker/jingle.mod'));
const GREETINGS = readFileSync(resolve(process.cwd(), 'fixtures/tracker/greetings.mod'));

function makeCtx(filename: string, signal?: AbortSignal): DecodeContext {
  return {
    signal: signal ?? new AbortController().signal,
    progress: (): void => {},
    filename,
  };
}

function wavHeader(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes.subarray(0, 4));
}

describe('tracker decode (MOD)', () => {
  it('decodes jingle.mod metadata and renders a WAV', async () => {
    const decoded = await decodeMod(JINGLE, makeCtx('jingle.mod'));
    const mod = decoded.payload as TrackerModule;

    expect(mod.title).toBe('Revenant Demo Jingle');
    expect(mod.channels).toBe(4);
    expect(mod.patternCount).toBe(1);
    expect(mod.orderCount).toBe(1);
    expect(mod.durationSeconds).toBeCloseTo(7.68, 1);
    expect(mod.samples.some((s) => s.name === 'BASS SQUARE')).toBe(true);
    expect(wavHeader(mod.wav)).toBe('RIFF');
    expect(String.fromCharCode(...mod.wav.subarray(8, 12))).toBe('WAVE');
    expect(decoded.fidelity).toBe('full');
  });

  it('decodes greetings.mod and exposes the sample-name greeting', async () => {
    const decoded = await decodeMod(GREETINGS, makeCtx('greetings.mod'));
    const mod = decoded.payload as TrackerModule;

    expect(mod.title).toBe('Greetings From 1994');
    expect(mod.channels).toBe(4);
    expect(mod.patternCount).toBe(2);
    expect(mod.orderCount).toBe(3);
    expect(mod.durationSeconds).toBeCloseTo(23.04, 1);
    expect(mod.samples.map((s) => s.name)).toContain('HI THERE BBS WORLD');
    expect(mod.samples.map((s) => s.name)).toContain('CALL NODE 1 AT 14400');
    expect(mod.wav.length).toBeGreaterThan(44);
  });

  it('reports progress and ends at 1', async () => {
    const fractions: number[] = [];
    await decodeMod(JINGLE, {
      signal: new AbortController().signal,
      progress: (f) => fractions.push(f),
      filename: 'jingle.mod',
    });
    expect(fractions.length).toBeGreaterThan(0);
    expect(fractions[fractions.length - 1]).toBe(1);
  });

  it('throws CORRUPT for a truncated module', async () => {
    await expect(decodeMod(JINGLE.subarray(0, 100), makeCtx('bad.mod'))).rejects.toMatchObject({
      code: 'CORRUPT',
    });
  });

  it('throws ABORTED when the caller aborts', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(decodeMod(JINGLE, makeCtx('jingle.mod', controller.signal))).rejects.toMatchObject({
      code: 'ABORTED',
    });
  });
});
