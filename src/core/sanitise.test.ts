import { describe, it, expect } from 'vitest';
import { sanitiseString, sanitiseFilename } from './sanitise.ts';

describe('sanitiseString', () => {
  it('strips control characters', () => {
    expect(sanitiseString('evil\x00\x01\x1Fname')).toBe('evilname');
  });

  it('strips C1 control characters', () => {
    expect(sanitiseString('a\u0080b\u009Fc')).toBe('abc');
  });

  it('strips bidi override characters', () => {
    expect(sanitiseString('hello\u202Eworld')).toBe('helloworld');
    expect(sanitiseString('a\u202Ab\u202Bc\u202Cd\u202E')).toBe('abcd');
    expect(sanitiseString('x\u2066y\u2067z\u2068w\u2069')).toBe('xyzw');
  });

  it('caps at 256 characters', () => {
    const long = 'a'.repeat(300) + '.bin';
    const out = sanitiseString(long, 256);
    expect(out.length).toBe(256);
    expect(out).toBe('a'.repeat(256));
  });

  it('does not truncate short strings', () => {
    expect(sanitiseString('short.txt')).toBe('short.txt');
  });
});

describe('sanitiseFilename', () => {
  it('strips bidi override', () => {
    expect(sanitiseFilename('hello\u202Eworld.txt')).toBe('helloworld.txt');
  });

  it('caps at 256 characters', () => {
    const out = sanitiseFilename('a'.repeat(300) + '.bin');
    expect(out.length).toBe(256);
  });

  it('strips control characters', () => {
    expect(sanitiseFilename('evil\x00\x01\x1Fname.swf')).toBe('evilname.swf');
  });

  it('removes path separators', () => {
    expect(sanitiseFilename('..\\evil.exe')).toBe('evil.exe');
    expect(sanitiseFilename('folder/file.swf')).toBe('folderfile.swf');
  });

  it('removes Windows drive prefix', () => {
    expect(sanitiseFilename('C:\\evil.exe')).toBe('evil.exe');
  });

  it('removes colons', () => {
    expect(sanitiseFilename('file:name.txt')).toBe('filename.txt');
  });

  it('collapses leading .. traversal', () => {
    expect(sanitiseFilename('../evil.exe')).toBe('evil.exe');
    expect(sanitiseFilename('../../etc/passwd')).toBe('etcpasswd');
  });

  it('falls back to unnamed when empty after stripping', () => {
    expect(sanitiseFilename('\u202A\u202B\u202C')).toBe('unnamed');
    expect(sanitiseFilename('')).toBe('unnamed');
    expect(sanitiseFilename('\x00\x01')).toBe('unnamed');
  });

  it('is a no-op on clean input', () => {
    expect(sanitiseFilename('normal.swf')).toBe('normal.swf');
  });

  it('is idempotent', () => {
    const input = '..\\evil\u202E.exe';
    expect(sanitiseFilename(sanitiseFilename(input))).toBe(sanitiseFilename(input));
  });

  it('trims whitespace', () => {
    expect(sanitiseFilename('  spaced.swf  ')).toBe('spaced.swf');
  });
});
