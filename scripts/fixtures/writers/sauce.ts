/**
 * @file        scripts/fixtures/writers/sauce.ts
 * @purpose     Builds a 128-byte SAUCE metadata record (ACiD/ANSI art standard).
 * @layer       dev tooling
 * @reference   SAUCE v00.5 layout: ID(5) version(2) title(35) author(20) group(20)
 *              date(8) fileSize(4) dataType(1) fileType(1) tInfo1-4(2 each)
 *              comments(1) tFlags(1) tInfoS(22) = 128 bytes.
 */

import { ascii, assert, concatBytes, fixedAscii, u16le, u32le } from '../lib.ts';

export interface SauceFields {
  /** Size of the art data that precedes the record (excludes the 0x1A EOF marker). */
  fileSize: number;
  title: string;
  author: string;
  group: string;
  /** CCYYMMDD. */
  date: string;
  /** 1 = character stream, 5 = binary text. */
  dataType: number;
  /** For dataType 1: 1 = ANSI, 2 = ANSI iCE. */
  fileType: number;
  tInfo1?: number;
  tInfo2?: number;
  tFlags?: number;
}

export const SAUCE_RECORD_LENGTH = 128;
/** ANSI art files place an EOF (SUB) byte immediately before the SAUCE record. */
export const EOF_MARKER = 0x1a;

export function buildSauce(fields: SauceFields): Uint8Array {
  const record = concatBytes(
    ascii('SAUCE'),
    ascii('00'),
    fixedAscii(fields.title, 35, 0),
    fixedAscii(fields.author, 20, 0),
    fixedAscii(fields.group, 20, 0),
    ascii(fields.date),
    u32le(fields.fileSize),
    new Uint8Array([fields.dataType, fields.fileType]),
    u16le(fields.tInfo1 ?? 0),
    u16le(fields.tInfo2 ?? 0),
    u16le(0),
    u16le(0),
    new Uint8Array([0, fields.tFlags ?? 0]),
    new Uint8Array(22),
  );
  assert(
    record.length === SAUCE_RECORD_LENGTH,
    `SAUCE record must be ${SAUCE_RECORD_LENGTH} bytes, got ${record.length}`,
  );
  assert(fields.date.length === 8, 'SAUCE date must be 8 characters (CCYYMMDD)');
  return record;
}
