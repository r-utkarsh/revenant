/**
 * @file        src/handlers/images/index.ts
 * @purpose     Assembles the images handler (sniff + decode + View + exporters) and registers it
 *              in the core handler registry.
 * @layer       handler (wires the handler pieces into the frozen src/core Handler contract)
 * @keyFunctions
 *   - imagesHandler: Handler<ImageRgba>
 * @invariants  Registers exactly once per process; sniff never throws; decode errors surface as
 *              RevenantError and are never swallowed.
 * @security    No network, no file I/O in sniff/decode; decoded pixels stay in memory only.
 * @tests       src/handlers/images/conformance.test.ts
 * @spec        handler-images spec (REQ-IM-1..REQ-IM-6), blueprint §7, §8.5
 */

import { register } from '../../core/registry.ts';
import type { Handler } from '../../core/types.ts';
import { sniff } from './sniff.ts';
import { decodeImage } from './decode.ts';
import { ImageView } from './View.tsx';
import { imageExporters } from './exporters.ts';
import type { ImageRgba } from './decode.ts';

export const IMAGES_HANDLER_ID = 'images';

export const imagesHandler: Handler<ImageRgba> = {
  id: IMAGES_HANDLER_ID,
  formats: [
    {
      id: 'pcx',
      name: 'PCX image',
      software: 'PC Paintbrush / ZSoft',
      extensions: ['pcx'],
    },
    {
      id: 'tga',
      name: 'TGA image',
      software: 'Truevision Targa',
      extensions: ['tga'],
    },
  ],
  sniff: (probe) => sniff(probe),
  decode: (bytes, ctx) => decodeImage(bytes, ctx),
  View: ImageView,
  exporters: imageExporters,
};

register(imagesHandler as unknown as Handler);
