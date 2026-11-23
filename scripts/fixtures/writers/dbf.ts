/**
 * @file        scripts/fixtures/writers/dbf.ts
 * @purpose     dBASE III (.dbf) fixtures: 32-byte header, field descriptors,
 *              0x0D terminator, fixed-width records, 0x1A EOF.
 * @layer       dev tooling
 * @reference   Header: version(1) y/m/d(3, year-1900) recordCount(4 LE)
 *              headerLength(2 LE) recordLength(2 LE) ... languageDriver at 29.
 *              Field descriptor: name(11) type(1) offset(4 LE) length(1)
 *              decimals(1) reserved(14). Record: 0x20 flag + fixed-width fields.
 */

import { ascii, assert, concatBytes, fixedAscii, u16le, u32le, u8 } from '../lib.ts';
import type { GeneratedFixture } from '../lib.ts';

type FieldType = 'C' | 'N';

interface FieldSpec {
  name: string;
  type: FieldType;
  length: number;
  decimals?: number;
}

type RecordValue = string | Uint8Array;

interface DbfOptions {
  fields: FieldSpec[];
  records: Array<Record<string, RecordValue>>;
  /** dBASE language driver id: 0x01 = CP437, 0x03 = CP1252. */
  languageDriver: number;
  /** Bytes for the header date (year since 1900, month, day). */
  date: [number, number, number];
}

function fieldDescriptor(field: FieldSpec, offset: number): Uint8Array {
  assert(field.name.length <= 11, `DBF field name too long: ${field.name}`);
  assert(field.length >= 1 && field.length <= 255, `DBF field length out of range: ${field.name}`);
  return concatBytes(
    fixedAscii(field.name, 11, 0),
    ascii(field.type),
    u32le(offset),
    u8(field.length, field.decimals ?? 0),
    new Uint8Array(14),
  );
}

function encodeValue(field: FieldSpec, value: RecordValue): Uint8Array {
  if (field.type === 'N') {
    const text = typeof value === 'string' ? value : String(value);
    assert(text.length <= field.length, `DBF numeric value too long for ${field.name}`);
    const out = new Uint8Array(field.length).fill(0x20);
    out.set(ascii(text), field.length - text.length);
    return out;
  }
  const raw = typeof value === 'string' ? ascii(value) : value;
  assert(raw.length <= field.length, `DBF character value too long for ${field.name}`);
  const out = new Uint8Array(field.length).fill(0x20);
  out.set(raw, 0);
  return out;
}

export function buildDbf(options: DbfOptions): Uint8Array {
  const headerLength = 32 + options.fields.length * 32 + 1;
  const recordLength = 1 + options.fields.reduce((sum, field) => sum + field.length, 0);
  assert(headerLength <= 0xffff && recordLength <= 0xffff, 'DBF header/record length overflow');

  const header = new Uint8Array(32);
  header[0] = 0x03; // dBASE III, no memo
  header[1] = options.date[0];
  header[2] = options.date[1];
  header[3] = options.date[2];
  header.set(u32le(options.records.length), 4);
  header.set(u16le(headerLength), 8);
  header.set(u16le(recordLength), 10);
  header[28] = 0x00; // no MDX
  header[29] = options.languageDriver;

  let offset = 1; // field data offsets include the deletion-flag byte
  const descriptors = options.fields.map((field) => {
    const descriptor = fieldDescriptor(field, offset);
    offset += field.length;
    return descriptor;
  });

  const records = options.records.map((record) => {
    const parts: Uint8Array[] = [u8(0x20)]; // not deleted
    for (const field of options.fields) {
      const value = record[field.name];
      assert(value !== undefined, `DBF record is missing field ${field.name}`);
      parts.push(encodeValue(field, value));
    }
    return concatBytes(...parts);
  });

  return concatBytes(
    header,
    ...descriptors,
    u8(0x0d),
    ...records,
    u8(0x1a),
  );
}

export function buildDbfFixtures(): GeneratedFixture[] {
  const vendors = buildDbf({
    date: [126, 11, 23], // 2026-11-23
    languageDriver: 0x03, // CP1252
    fields: [
      { name: 'NAME', type: 'C', length: 20 },
      { name: 'TITLE', type: 'C', length: 24 },
      { name: 'YEAR', type: 'N', length: 4, decimals: 0 },
      { name: 'SCORE', type: 'N', length: 5, decimals: 1 },
    ],
    records: [
      { NAME: 'Ada Lovelace', TITLE: 'First Programmer', YEAR: '1843', SCORE: '99.5' },
      { NAME: 'Grace Hopper', TITLE: 'Compiler Midwife', YEAR: '1952', SCORE: '98.0' },
      { NAME: 'Alan Turing', TITLE: 'Machine Dreamer', YEAR: '1936', SCORE: '97.5' },
    ],
  });

  // A CP437 byte (0x82 = e-acute) proves the DOS codepage path is decodable.
  const dosNames = buildDbf({
    date: [126, 11, 23],
    languageDriver: 0x01, // CP437
    fields: [
      { name: 'NAME', type: 'C', length: 18 },
      { name: 'CITY', type: 'C', length: 16 },
      { name: 'NODE', type: 'N', length: 3, decimals: 0 },
    ],
    records: [
      { NAME: concatBytes(ascii('ANDR'), u8(0x82)), CITY: 'PARIS', NODE: '1' },
      { NAME: 'SYSOP', CITY: 'BERLIN', NODE: '2' },
    ],
  });

  return [
    {
      path: 'fixtures/spreadsheet/vendors.dbf',
      formatId: 'dbf',
      bytes: vendors,
      notes:
        'dBASE III, 4 fields (C/N), 3 records, CP1252 language driver, 0x1A EOF. ' +
        'Golden rows: Ada Lovelace / Grace Hopper / Alan Turing.',
    },
    {
      path: 'fixtures/spreadsheet/dos-names.dbf',
      formatId: 'dbf',
      bytes: dosNames,
      notes: 'dBASE III, CP437 language driver, one NAME field containing 0x82 (e-acute) for codepage tests.',
    },
  ];
}
