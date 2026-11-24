/**
 * @file        src/handlers/tracker/sniff.ts
 * @purpose     Tracker sniff: identifies ProTracker MOD modules by the 4-byte tag at offset 1080,
 *              with a conservative extension-only fallback.
 * @layer       handlers/tracker (pure: reads only the probe, never throws)
 * @keyFunctions
 *   - sniff(probe: FileProbe): SniffResult[]
 * @invariants  Extension alone never exceeds 0.6; empty/random inputs return []; tag is read only
 *              when the probe head is large enough.
 * @security    No network, no global state; only bounded reads from the probe.
 * @tests       src/handlers/tracker/sniff.test.ts
 * @spec        handler-tracker spec (REQ-TR-1..REQ-TR-3), blueprint §7, §8.3
 */

import type { FileProbe, SniffResult } from '../../core/types.ts';

const TAG_OFFSET = 1080;
const TAG_LENGTH = 4;
const EXTENSION_CAP = 0.6;
const TAG_CONFIDENCE = 0.9;

const TAG_CHANNELS: Record<string, number> = {
  'M.K.': 4,
  'M!K!': 4,
  '4CHN': 4,
  '6CHN': 6,
  '8CHN': 8,
  FLT4: 4,
  FLT8: 8,
};

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot === -1 || dot === name.length - 1) {
    return '';
  }
  return name.slice(dot + 1).toLowerCase();
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i += 1) {
    const b = bytes[offset + i] ?? 0;
    out += b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : ' ';
  }
  return out;
}

function readTitle(head: Uint8Array): string {
  return readAscii(head, 0, 20).trim();
}

export function sniff(probe: FileProbe): SniffResult[] {
  if (probe.size === 0) {
    return [];
  }

  const ext = extensionOf(probe.name);
  if (probe.head.length >= TAG_OFFSET + TAG_LENGTH) {
    const tag = readAscii(probe.head, TAG_OFFSET, TAG_LENGTH);
    const channels = TAG_CHANNELS[tag];
    if (channels !== undefined) {
      const title = readTitle(probe.head);
      const evidence = [`MOD tag ${tag} at offset 1080`, `${channels} channels`];
      if (title) {
        evidence.push(`title "${title}"`);
      }
      return [{ formatId: 'mod', confidence: TAG_CONFIDENCE, evidence }];
    }
  }

  if (ext === 'mod') {
    return [
      {
        formatId: 'mod',
        confidence: EXTENSION_CAP,
        evidence: ['Extension-only match: .mod'],
      },
    ];
  }

  return [];
}
