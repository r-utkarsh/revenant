/**
 * @file        src/handlers/images/exporters.ts
 * @purpose     Image embalm exports: PNG over the decoded RGBA payload.
 * @layer       handlers/images (pure: no I/O; Blob only at the Exporter interface edge)
 * @keyFunctions
 *   - pngExporter: Exporter<ImageRgba>
 * @invariants  Deterministic PNG bytes; no metadata chunks; Blob type is image/png.
 * @security    Pixel data only; no user ids, no scripts, no HTML.
 * @tests       src/handlers/images/exporters.test.ts
 * @spec        handler-images spec (REQ-IM-6), blueprint §8.5, §10.2
 */

import type { Decoded, Exporter } from '../../core/types.ts';
import type { ImageRgba } from './decode.ts';
import { encodeRgbaPng } from './png.ts';

export const pngExporter: Exporter<ImageRgba> = {
  id: 'png',
  label: 'PNG image',
  mime: 'image/png',
  extension: 'png',
  async run(decoded: Decoded<ImageRgba>): Promise<Blob> {
    const png = encodeRgbaPng(decoded.payload);
    return new Blob([png], { type: 'image/png' });
  },
};

export const imageExporters: Exporter<ImageRgba>[] = [pngExporter];
