/**
 * @file        src/handlers/ansi/exporters.test.ts
 * @purpose     Tests for the ANSI exports: Unicode TXT, SAUCE JSON, PNG.
 * @covers      src/handlers/ansi/exporters.ts
 * @spec        handler-ansi spec (REQ-AN-5), blueprint §8.4, §10.2
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeAnsi } from './decode.ts';
import { inflateSync } from 'node:zlib';
import { toUnicodeTxt, toSauceJson, encodePng } from './exporters.ts';
import type { Decoded } from '../../core/types.ts';
import type { AnsiCellGrid } from './decode.ts';

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let k = 0; k < 8; k += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const BBS_ART = readFileSync(resolve(process.cwd(), 'fixtures/ansi/bbs-art.ans'));

function makeCtx(filename: string): Parameters<typeof decodeAnsi>[1] {
  const controller = new AbortController();
  return { signal: controller.signal, progress: (): void => {}, filename };
}

describe('ansi exporters', () => {
  it('unicode txt export renders the cell grid as plain text lines', async () => {
    const decoded = await decodeAnsi(BBS_ART, makeCtx('bbs-art.ans'));
    const text = await toUnicodeTxt(decoded.payload);

    const lines = text.split('\n');
    expect(lines.length).toBe((decoded.payload.rows as number));
    expect(lines.join('\n')).toContain('╔');
    expect(lines.join('\n')).not.toContain('\x1b');
  });

  it('sauce json export emits the SAUCE record document with the grid', async () => {
    const decoded = await decodeAnsi(BBS_ART, makeCtx('bbs-art.ans'));
    const json = JSON.parse(await toSauceJson(decoded as Decoded<AnsiCellGrid>));

    expect(json.magic).toBe('SAUCE00');
    expect(json.version).toBe('00');
    expect(json.grid.cols).toBe(80);
    expect(json.grid.rows).toBe(14);
    expect(json.fidelity).toBe('full');
  });

  it('png export is a valid PNG: chunk CRCs match and IDAT inflates to the raw scanlines', async () => {
    // A tall grid forces more than one 65535-byte stored deflate block.
    const tall = new TextEncoder().encode('X\n'.repeat(400));
    const decoded = await decodeAnsi(tall, makeCtx('tall.ans'));
    const png = encodePng(decoded.payload);
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    let offset = 8;
    const idat: Uint8Array[] = [];
    const types: string[] = [];
    while (offset < png.length) {
      const length = view.getUint32(offset);
      const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
      const body = png.subarray(offset + 4, offset + 8 + length);
      const crc = view.getUint32(offset + 8 + length);
      expect(crc32(body)).toBe(crc);
      types.push(type);
      if (type === 'IDAT') idat.push(png.subarray(offset + 8, offset + 8 + length));
      offset += 12 + length;
    }
    expect(types).toEqual(['IHDR', 'IDAT', 'IEND']);
    const raw = inflateSync(Buffer.concat(idat));
    expect(raw.length).toBe(decoded.payload.rows * (1 + decoded.payload.cols * 3));
    expect(raw.length).toBeGreaterThan(65535);
  });

  it('png export emits a PNG blob with the signature and the grid dimensions', async () => {
    const decoded = await decodeAnsi(BBS_ART, makeCtx('bbs-art.ans'));
    const png = await encodePng(decoded.payload);

    expect(png[0]).toBe(0x89);
    expect(png[1]).toBe(0x50); // 'P'
    expect(png[2]).toBe(0x4e); // 'N'
    expect(png[3]).toBe(0x47); // 'G'
    // IHDR: width (BE u32 at offset 16) and height (BE u32 at offset 20)
    const width = (png[16]! << 24) | (png[17]! << 16) | (png[18]! << 8) | png[19]!;
    const height = (png[20]! << 24) | (png[21]! << 16) | (png[22]! << 8) | png[23]!;
    expect(width).toBe(80);
    expect(height).toBe(14);
  });
});
