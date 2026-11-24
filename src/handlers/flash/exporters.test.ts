/**
 * @file        src/handlers/flash/exporters.test.ts
 * @purpose     Tests for Flash exporters: original SWF bytes preserved and embed HTML is same-origin.
 * @covers      src/handlers/flash/exporters.ts
 * @spec        handler-flash spec (REQ-FL-5), blueprint §8.1
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeSwf } from './decode.ts';
import { swfExporter, embedExporter, toEmbedHtml } from './exporters.ts';

function readBlob(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe('flash exporters', () => {
  it('exports original SWF bytes unchanged', async () => {
    const bytes = readFileSync(resolve(process.cwd(), 'fixtures/flash/hello-fws.swf'));
    const decoded = await decodeSwf(bytes, { signal: new AbortController().signal, progress: () => {}, filename: 'hello-fws.swf' });
    const out = await readBlob(await swfExporter.run(decoded));
    expect(Array.from(out)).toEqual(Array.from(bytes));
    expect(swfExporter.mime).toBe('application/x-shockwave-flash');
  });

  it('exports a same-origin embed snippet referencing /ruffle/ruffle.js', async () => {
    const bytes = readFileSync(resolve(process.cwd(), 'fixtures/flash/hello-fws.swf'));
    const decoded = await decodeSwf(bytes, { signal: new AbortController().signal, progress: () => {}, filename: 'hello-fws.swf' });
    const html = toEmbedHtml();
    expect(html).toContain('/ruffle/ruffle.js');
    expect(html).not.toMatch(/https?:\/\//);
    const blob = await embedExporter.run(decoded);
    expect(blob.type).toContain('text/html');
  });
});
