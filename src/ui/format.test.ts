/**
 * @file        src/ui/format.test.ts
 * @purpose     Tests for display formatting: byte counts, short hashes, relative times, format tags.
 * @covers      src/ui/format.ts
 */

import { describe, it, expect } from 'vitest';
import { formatAccent, formatBytes, formatTag, relativeTime, shortSha } from './format.ts';

describe('ui format helpers', () => {
  it('formats exact byte counts and short hashes', () => {
    expect(formatBytes(0)).toBe('0 bytes');
    expect(formatBytes(1)).toBe('1 byte');
    expect(formatBytes(4737)).toBe('4,737 bytes');
    expect(shortSha('5df213b5d246c5840bf609b1de96e27902a7134080052e0a079bc32a03ee5a8e')).toBe('5df213b5…ee5a8e');
    expect(shortSha(undefined)).toBe('');
  });

  it('describes how long ago a file was exhumed', () => {
    const now = Date.UTC(2026, 10, 30, 12);
    expect(relativeTime(now - 5_000, now)).toBe('Just now');
    expect(relativeTime(now - 120_000, now)).toBe('2 min ago');
    expect(relativeTime(now - 3_600_000, now)).toBe('1 h ago');
    expect(relativeTime(now - 86_400_000, now)).toBe('Yesterday');
    expect(relativeTime(now - 3 * 86_400_000, now)).toBe('3 days ago');
    expect(relativeTime(Date.UTC(2026, 0, 2), now)).toBe('2026-01-02');
  });

  it('maps format ids to tags and accents', () => {
    expect(formatTag('swf')).toBe('Flash');
    expect(formatTag('weird-format-id')).toBe('weird-fo');
    expect(formatAccent('swf')).toBe('ember');
    expect(formatAccent('slk')).toBe('phosphor');
    expect(formatAccent('mod')).toBe('spectral');
    expect(formatAccent('pcx')).toBe('neutral');
  });
});
