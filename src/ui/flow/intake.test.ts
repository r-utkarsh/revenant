/**
 * @file        src/ui/flow/intake.test.ts
 * @purpose     Tests for the file intake pipeline: probe, SHA-256, identify and default
 *              candidate selection for real fixtures and hostile filenames.
 * @covers      src/ui/flow/intake.ts
 * @spec        blueprint §12 (B1 shell wiring), core-identify REQ-3
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EmptyFileError, intakeFile } from './intake.ts';
import { RevenantError } from '../../core/types.ts';

// jsdom 24 does not implement Blob.prototype.arrayBuffer(). Patch it once so
// intakeFile (which reads file.slice().arrayBuffer()) can read bytes in tests.
if (typeof Blob.prototype.arrayBuffer !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- jsdom shim for tests
  (Blob.prototype as any).arrayBuffer = async function (this: Blob): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = reject;
      reader.readAsArrayBuffer(this);
    });
  };
}

function fixtureFile(relativePath: string, name?: string): File {
  const bytes = readFileSync(resolve(process.cwd(), relativePath));
  return new File([new Uint8Array(bytes)], name ?? (relativePath.split('/').pop() ?? 'file'));
}

describe('intakeFile', () => {
  it('probes, hashes and identifies an ANSI fixture', async () => {
    const file = fixtureFile('fixtures/ansi/bbs-art.ans');
    const intake = await intakeFile(file);

    expect(intake.filename).toBe('bbs-art.ans');
    expect(intake.sizeBytes).toBe(file.size);
    expect(intake.sha256).toBe('afd6a96e4a5ad1add1a6b0d08ebce0cb835a338db86f1134bac7eaeccc83ea34');
    expect(intake.bytes.length).toBe(file.size);

    const ansi = intake.candidates.find((c) => c.formatId === 'ansi');
    expect(ansi).toBeDefined();
    expect(ansi?.handlerId).toBe('ansi');
    expect(ansi?.confidence).toBe(0.9);

    expect(intake.chosen?.handlerId).toBe('ansi');
    expect(intake.chosen?.formatId).toBe('ansi');
  });

  it('leaves a single 0.8 candidate for the user to pick (below the 0.85 preselect rule)', async () => {
    const file = fixtureFile('fixtures/spreadsheet/vendors.slk');
    const intake = await intakeFile(file);

    expect(intake.candidates).toHaveLength(1);
    expect(intake.candidates[0].formatId).toBe('slk');
    expect(intake.candidates[0].confidence).toBe(0.8);
    expect(intake.chosen).toBeNull();
  });

  it('returns no candidates and no selection for an unknown file', async () => {
    const file = new File([new TextEncoder().encode('hello world')], 'notes.txt');
    const intake = await intakeFile(file);

    expect(intake.candidates).toHaveLength(0);
    expect(intake.chosen).toBeNull();
  });

  it('sanitises hostile filenames before display', async () => {
    const file = fixtureFile('fixtures/ansi/bbs-art.ans', '..\\evil\u0000:art.ans');
    const intake = await intakeFile(file);

    expect(intake.filename).toBe('evilart.ans');
  });

  it('rejects oversized files with TOO_LARGE before reading', async () => {
    const fake = { size: 65 * 1024 * 1024, name: 'huge.ans' } as File;
    await expect(intakeFile(fake)).rejects.toMatchObject({ code: 'TOO_LARGE' });
    await expect(intakeFile(fake)).rejects.toBeInstanceOf(RevenantError);
  });

  it('rejects a 0-byte file at intake, before probing or hashing', async () => {
    const steps: number[] = [];
    const promise = intakeFile(new File([], 'empty.ans'), (n) => steps.push(n));
    await expect(promise).rejects.toBeInstanceOf(EmptyFileError);
    await expect(promise).rejects.toBeInstanceOf(RevenantError);
    expect(steps).toEqual([]);
  });
});
