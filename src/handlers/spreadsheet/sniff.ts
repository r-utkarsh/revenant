/**
 * @file        src/handlers/spreadsheet/sniff.ts
 * @purpose     Spreadsheet sniff: identifies SYLK (SLK) text and dBASE III (DBF)
 *              binary headers, with extension-only fallback capped at 0.6.
 * @layer       handlers/spreadsheet (pure: reads only the probe, never throws)
 * @keyFunctions
 *   - sniff(probe: FileProbe): SniffResult[]
 * @invariants  Extension alone never exceeds 0.6; empty/1-byte/random inputs return [].
 * @security    No network, no global state; input bytes are read-only.
 * @tests       src/handlers/spreadsheet/sniff.test.ts
 * @spec        handler-spreadsheet spec (REQ-SS-1..REQ-SS-4), blueprint §7, §8.2
 */

import type { FileProbe, SniffResult } from '../../core/types.ts';

const SLK_MAGIC = 'ID;P';
const DBF_VERSION_DBASE_III = 0x03;

const EXTENSION_CAP = 0.6;
const SIGNATURE_CONFIDENCE = 0.8;

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot === -1 || dot === name.length - 1) {
    return '';
  }
  return name.slice(dot + 1).toLowerCase();
}

function headText(probe: FileProbe): string {
  return new TextDecoder().decode(probe.head).replace(/\0/g, '');
}

export function sniff(probe: FileProbe): SniffResult[] {
  if (probe.size === 0) {
    return [];
  }

  const head = headText(probe);
  const ext = extensionOf(probe.name);
  const results: SniffResult[] = [];

  // SLK: SYLK magic at offset 0.
  if (head.startsWith(SLK_MAGIC)) {
    results.push({
      formatId: 'slk',
      confidence: SIGNATURE_CONFIDENCE,
      evidence: [`SYLK magic '${SLK_MAGIC}' at offset 0`],
    });
    return results;
  }

  // DBF: dBASE III version byte at offset 0.
  if (probe.head.length > 0 && probe.head[0] === DBF_VERSION_DBASE_III) {
    results.push({
      formatId: 'dbf',
      confidence: SIGNATURE_CONFIDENCE,
      evidence: ['dBASE III version byte 0x03 at offset 0'],
    });
    return results;
  }

  // Extension-only fallback, capped at 0.6.
  if (ext === 'slk' || ext === 'dbf') {
    results.push({
      formatId: ext,
      confidence: EXTENSION_CAP,
      evidence: [`Extension-only match: .${ext}`],
    });
  }

  return results;
}
