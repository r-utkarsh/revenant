/**
 * @file        src/ui/Gallery/samples.ts
 * @purpose     The Gallery's sample files: five self-made fixtures (fixtures/MANIFEST.json, MIT),
 *              inlined into the bundle as data URLs and turned back into File objects on click.
 * @layer       ui (no network: the bytes are part of the app bundle, security contract rule 17)
 * @keyFunctions
 *   - GALLERY_SAMPLES: GallerySample[]
 *   - sampleBytes(sample): Uint8Array
 *   - sampleFile(sample): File
 * @tests       src/ui/Gallery/index.test.tsx (bytes equal the fixtures)
 */

import helloFws from '../../../fixtures/flash/hello-fws.swf?inline';
import vendorsSlk from '../../../fixtures/spreadsheet/vendors.slk?inline';
import jingleMod from '../../../fixtures/tracker/jingle.mod?inline';
import bbsArt from '../../../fixtures/ansi/bbs-art.ans?inline';
import bonesPcx from '../../../fixtures/images/bones-8bit.pcx?inline';

export type SampleThumb = 'flash' | 'sheet' | 'tracker' | 'ansi' | 'image';

export interface GallerySample {
  name: string;
  /** Fixture path, for the record; the bytes come from `dataUrl`. */
  fixture: string;
  formatName: string;
  formatId: string;
  thumb: SampleThumb;
  dataUrl: string;
}

export const GALLERY_SAMPLES: GallerySample[] = [
  { name: 'hello-fws.swf', fixture: 'fixtures/flash/hello-fws.swf', formatName: 'Flash movie', formatId: 'swf', thumb: 'flash', dataUrl: helloFws },
  { name: 'vendors.slk', fixture: 'fixtures/spreadsheet/vendors.slk', formatName: 'SYLK spreadsheet', formatId: 'slk', thumb: 'sheet', dataUrl: vendorsSlk },
  { name: 'jingle.mod', fixture: 'fixtures/tracker/jingle.mod', formatName: 'ProTracker module', formatId: 'mod', thumb: 'tracker', dataUrl: jingleMod },
  { name: 'bbs-art.ans', fixture: 'fixtures/ansi/bbs-art.ans', formatName: 'ANSI / BBS art', formatId: 'ansi', thumb: 'ansi', dataUrl: bbsArt },
  { name: 'bones-8bit.pcx', fixture: 'fixtures/images/bones-8bit.pcx', formatName: 'PCX image', formatId: 'pcx', thumb: 'image', dataUrl: bonesPcx },
];

/** Decodes the inlined data URL (base64) without fetch, so no request is made. */
export function sampleBytes(sample: GallerySample): Uint8Array {
  const comma = sample.dataUrl.indexOf(',');
  const meta = sample.dataUrl.slice(0, comma);
  const body = sample.dataUrl.slice(comma + 1);
  if (!meta.endsWith(';base64')) {
    return new TextEncoder().encode(decodeURIComponent(body));
  }
  const binary = atob(body);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export function sampleFile(sample: GallerySample): File {
  return new File([sampleBytes(sample) as BlobPart], sample.name, { type: 'application/octet-stream' });
}
