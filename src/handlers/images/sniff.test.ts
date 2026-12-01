/**
 * @file        src/handlers/images/sniff.test.ts
 * @purpose     Tests for the images sniff: PCX header structure, TGA header structure with and
 *              without the TRUEVISION-XFILE footer, extension-only cap, and negatives.
 * @covers      src/handlers/images/sniff.ts
 * @spec        handler-images spec (REQ-IM-1..REQ-IM-4), blueprint §7, §8.5
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sniff } from './sniff.ts';
import type { FileProbe } from '../../core/types.ts';

function probeFromFile(relativePath: string): FileProbe {
  const bytes = readFileSync(resolve(process.cwd(), relativePath));
  const size = bytes.length;
  const head = bytes.subarray(0, Math.min(4096, size));
  const tail = bytes.subarray(Math.max(0, size - 4096), size);
  const name = relativePath.split('/').pop() ?? 'file';
  return { name, size, head, tail };
}

function probeFromBytes(bytes: Uint8Array, name: string): FileProbe {
  const size = bytes.length;
  const head = bytes.subarray(0, Math.min(4096, size));
  const tail = bytes.subarray(Math.max(0, size - 4096), size);
  return { name, size, head, tail };
}

function tgaWithoutFooter(bytes: Uint8Array): Uint8Array {
  return bytes.subarray(0, bytes.length - 26);
}

describe('images sniff', () => {
  it('identifies the 8bpp PCX fixture at confidence 0.9 with dimensions in evidence', () => {
    const results = sniff(probeFromFile('fixtures/images/bones-8bit.pcx'));
    expect(results).toHaveLength(1);
    expect(results[0].formatId).toBe('pcx');
    expect(results[0].confidence).toBe(0.9);
    expect(results[0].evidence.join(' ')).toContain('64x48');
    expect(results[0].evidence.join(' ')).toContain('8 bpp');
  });

  it('identifies the 4bpp PCX fixture at confidence 0.9', () => {
    const results = sniff(probeFromFile('fixtures/images/bones-4bit.pcx'));
    expect(results).toHaveLength(1);
    expect(results[0].formatId).toBe('pcx');
    expect(results[0].confidence).toBe(0.9);
    expect(results[0].evidence.join(' ')).toContain('4 bpp');
  });

  it('identifies TGA fixtures with a TRUEVISION-XFILE footer at confidence 0.8', () => {
    for (const path of [
      'fixtures/images/bones-raw.tga',
      'fixtures/images/bones-rle.tga',
      'fixtures/images/bones-paletted.tga',
    ]) {
      const results = sniff(probeFromFile(path));
      expect(results).toHaveLength(1);
      expect(results[0].formatId).toBe('tga');
      expect(results[0].confidence).toBe(0.8);
      expect(results[0].evidence.join(' ')).toContain('TRUEVISION-XFILE');
    }
  });

  it('returns TGA at 0.6 for a sane header without footer when the extension is .tga', () => {
    const bytes = tgaWithoutFooter(readFileSync(resolve(process.cwd(), 'fixtures/images/bones-raw.tga')));
    const results = sniff(probeFromBytes(bytes, 'bones-raw.tga'));
    expect(results).toHaveLength(1);
    expect(results[0].formatId).toBe('tga');
    expect(results[0].confidence).toBe(0.6);
  });

  it('returns no TGA candidate for a sane header without footer and a non-tga extension', () => {
    const bytes = tgaWithoutFooter(readFileSync(resolve(process.cwd(), 'fixtures/images/bones-raw.tga')));
    expect(sniff(probeFromBytes(bytes, 'bones-raw.bin'))).toEqual([]);
  });

  it('returns extension-only pcx and tga at confidence 0.6 without structure', () => {
    const text = new TextEncoder().encode('plain text, not an image');
    const pcx = sniff(probeFromBytes(text, 'note.pcx'));
    expect(pcx).toHaveLength(1);
    expect(pcx[0]).toMatchObject({ formatId: 'pcx', confidence: 0.6 });

    const tga = sniff(probeFromBytes(text, 'note.tga'));
    expect(tga).toHaveLength(1);
    expect(tga[0]).toMatchObject({ formatId: 'tga', confidence: 0.6 });
  });

  it('returns no candidate for an empty file', () => {
    expect(sniff(probeFromBytes(new Uint8Array(0), 'empty.pcx'))).toEqual([]);
  });

  it('returns no candidate for random bytes without a known extension', () => {
    const bytes = new Uint8Array(64).fill(0xab);
    expect(sniff(probeFromBytes(bytes, 'mystery.bin'))).toEqual([]);
  });

  it('returns no candidate for plain text without a known extension', () => {
    expect(sniff(probeFromBytes(new TextEncoder().encode('hello world'), 'readme.txt'))).toEqual([]);
  });
});
