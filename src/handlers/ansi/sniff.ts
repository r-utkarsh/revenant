/**
 * @file        src/handlers/ansi/sniff.ts
 * @purpose     ANSI/BBS art identification: SAUCE00 record detection plus ECMA-48 escape density.
 * @layer       handler (consumes the frozen src/core contract; handlers never edit core)
 * @keyFunctions
 *   - sniff(probe: FileProbe): SniffResult[]
 * @invariants  Never throws; returns [] when the probe is not ANSI-shaped.
 * @security    Reads only probe head/tail/size/name. No file bytes leave the handler.
 * @tests       src/handlers/ansi/sniff.test.ts
 * @spec        handler-ansi spec (REQ-AN-1..REQ-AN-3), blueprint §7, §8.4
 */

import type { FileProbe, SniffResult } from '../../core/types.ts';

const ANSI_FORMAT_ID = 'ansi';
const SAUCE_MAGIC = 'SAUCE00';
const SAUCE_RECORD_LENGTH = 128;
const ANSI_EXTENSIONS: ReadonlySet<string> = new Set(['ans', 'asc', 'diz', 'nfo']);
const CONFIDENCE_SAUCE = 0.9;
const CONFIDENCE_DENSITY = 0.6;

interface SaneSauce {
  title: string;
  author: string;
  group: string;
  date: string;
  fileSize: number;
  dataType: number;
  fileType: number;
  tInfo1: number;
  tInfo2: number;
}

function ascii(slice: Uint8Array): string {
  let out = '';
  for (let i = 0; i < slice.length; i += 1) {
    out += String.fromCharCode(slice[i] ?? 0);
  }
  return out;
}

function magicEquals(bytes: Uint8Array, offset: number, magic: string): boolean {
  const codes = [...magic].map((c) => c.charCodeAt(0));
  for (let i = 0; i < codes.length; i += 1) {
    if ((bytes[offset + i] ?? 0) !== codes[i]) {
      return false;
    }
  }
  return true;
}

function u32le(slice: Uint8Array): number {
  return (slice[0] ?? 0) | ((slice[1] ?? 0) << 8) | ((slice[2] ?? 0) << 16) | ((slice[3] ?? 0) << 24);
}

function u16le(slice: Uint8Array): number {
  return (slice[0] ?? 0) | ((slice[1] ?? 0) << 8);
}

/** Absolute byte offset -> probe slice, honouring head/tail overlap semantics. */
function bytesAt(probe: FileProbe, start: number, length: number): Uint8Array | null {
  const headEnd = Math.min(probe.size, probe.head.length);
  if (start >= 0 && start + length <= headEnd) {
    return probe.head.subarray(start, start + length);
  }
  const tailStart = probe.size - probe.tail.length;
  const off = start - tailStart;
  if (off < 0 || off + length > probe.tail.length) {
    return null;
  }
  return probe.tail.subarray(off, off + length);
}

/**
 * Validates the SAUCE record at size - 128. Returns the fields when the magic and
 * structure are sane, otherwise null.
 */
export function parseSauce(probe: FileProbe): SaneSauce | null {
  const start = probe.size - SAUCE_RECORD_LENGTH;
  if (start < 0) {
    return null;
  }
  const record = bytesAt(probe, start, SAUCE_RECORD_LENGTH);
  if (record === null) {
    return null;
  }
  const magic = ascii(record.subarray(0, SAUCE_MAGIC.length));
  if (magic !== SAUCE_MAGIC) {
    return null;
  }
  const title = ascii(record.subarray(7, 42)).replace(/\0+$/, '');
  const author = ascii(record.subarray(42, 62)).replace(/\0+$/, '');
  const group = ascii(record.subarray(62, 82)).replace(/\0+$/, '');
  const date = ascii(record.subarray(82, 90));
  const fileSize = u32le(record.subarray(90, 94));
  const dataType = record[94] ?? 0;
  const fileType = record[95] ?? 0;

  const sane =
    title.length > 0 &&
    author.length > 0 &&
    group.length > 0 &&
    /^\d{8}$/.test(date) &&
    fileSize === probe.size - SAUCE_RECORD_LENGTH - 1 &&
    (dataType === 1 || dataType === 5) &&
    (dataType !== 1 || fileType === 1 || fileType === 2);

  if (!sane) {
    return null;
  }
  const tInfo1 = u16le(record.subarray(96, 98));
  const tInfo2 = u16le(record.subarray(98, 100));
  return { title, author, group, date, fileSize, dataType, fileType, tInfo1, tInfo2 };
}

function extensionOf(name: string): string | null {
  const dot = name.lastIndexOf('.');
  if (dot < 0 || dot === name.length - 1) {
    return null;
  }
  const ext = name.slice(dot + 1).toLowerCase();
  return ANSI_EXTENSIONS.has(ext) ? ext : null;
}

/** True when the probe carries at least one well-formed ECMA-48 CSI sequence. */
function hasCsiEscape(probe: FileProbe): boolean {
  const buffers = [probe.head, probe.tail];
  for (const bytes of buffers) {
    for (let i = 0; i + 1 < bytes.length; i += 1) {
      if (bytes[i] !== 0x1b || bytes[i + 1] !== 0x5b) {
        continue;
      }
      let j = i + 2;
      let finalByte = -1;
      while (j < bytes.length) {
        const c = bytes[j] ?? 0;
        if (c >= 0x40 && c <= 0x7e) {
          finalByte = c;
          break;
        }
        j += 1;
      }
      if (finalByte >= 0) {
        return true;
      }
    }
  }
  return false;
}

/**
 * ANSI sniff: returns at most one candidate.
 * - SAUCE00 + sane structure -> confidence 0.9 (auto-select eligible).
 * - No SAUCE + CSI density + known ANSI ext -> confidence 0.6 (extension cap).
 * - Otherwise -> no candidate.
 * Never throws.
 */
export function sniff(probe: FileProbe): SniffResult[] {
  const sauce = parseSauce(probe);
  if (sauce) {
    const evidence = [
      `SAUCE ${SAUCE_MAGIC}`,
      `title: ${sauce.title}`,
      `author: ${sauce.author}`,
    ];
    return [{ formatId: ANSI_FORMAT_ID, confidence: CONFIDENCE_SAUCE, evidence }];
  }

  const ext = extensionOf(probe.name);
  if (ext !== null && hasCsiEscape(probe)) {
    return [
      {
        formatId: ANSI_FORMAT_ID,
        confidence: CONFIDENCE_DENSITY,
        evidence: ['ECMA-48 escape sequences', `extension: ${ext}`],
      },
    ];
  }

  return [];
}

/**
 * True when the probe carries a SAUCE00 record anchored at size - 128.
 * Does not check structure (see parseSauce for the full validity rules).
 */
export function hasAnsiSauce(probe: FileProbe): boolean {
  const start = probe.size - SAUCE_RECORD_LENGTH;
  if (start < 0) {
    return false;
  }
  const record = bytesAt(probe, start, SAUCE_MAGIC.length);
  if (!record) {
    return false;
  }
  return magicEquals(record, 0, SAUCE_MAGIC);
}
