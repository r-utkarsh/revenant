/**
 * @file        src/handlers/flash/sniff.ts
 * @purpose     SWF sniff: identifies FWS/CWS/ZWS signatures with a plausible header length check.
 * @layer       handlers/flash (pure: reads only the probe, never throws)
 * @keyFunctions
 *   - sniff(probe: FileProbe): SniffResult[]
 * @invariants  Extension alone never exceeds 0.6; empty/random inputs return []; no I/O.
 * @security    No network, no global state; only bounded reads from the probe.
 * @tests       src/handlers/flash/sniff.test.ts
 * @spec        handler-flash spec (REQ-FL-1..REQ-FL-3), blueprint §7, §8.1
 */

import type { FileProbe, SniffResult } from '../../core/types.ts';

const EXTENSION_CAP = 0.6;
const SWF_CONFIDENCE = 0.9;
const SIGNATURES = new Set(['FWS', 'CWS', 'ZWS']);

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot === -1 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toLowerCase();
}

function u32le(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

function readSwfHeader(head: Uint8Array, fileSize: number): { sig: string; version: number; length: number } | null {
  if (head.length < 8) return null;
  const sig = String.fromCharCode(head[0] ?? 0, head[1] ?? 0, head[2] ?? 0);
  if (!SIGNATURES.has(sig)) return null;
  const version = head[3] ?? 0;
  const length = u32le(head, 4);
  if (version === 0 || length < 8) return null;
  if (sig === 'FWS' && length < fileSize) return null;
  return { sig, version, length };
}

export function sniff(probe: FileProbe): SniffResult[] {
  if (probe.size === 0) return [];

  const header = readSwfHeader(probe.head, probe.size);
  if (header) {
    return [
      {
        formatId: 'swf',
        confidence: SWF_CONFIDENCE,
        evidence: [
          `SWF signature ${header.sig}, version ${header.version}`,
          `declared uncompressed length ${header.length} bytes`,
        ],
      },
    ];
  }

  if (extensionOf(probe.name) === 'swf') {
    return [{ formatId: 'swf', confidence: EXTENSION_CAP, evidence: ['Extension-only match: .swf'] }];
  }

  return [];
}
