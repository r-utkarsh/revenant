/**
 * @file        src/core/hash.test.ts
 * @purpose     Tests for sha256Hex: known vectors, determinism, subarray correctness.
 * @covers      src/core/hash.ts
 */

import { describe, it, expect } from 'vitest';
import { sha256Hex } from './hash.ts';

describe('sha256Hex', () => {
  it('returns a 64-char lowercase hex string', async () => {
    const hash = await sha256Hex(new Uint8Array([1, 2, 3]));
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is deterministic', async () => {
    const a = await sha256Hex(new Uint8Array([0xde, 0xad, 0xbe, 0xef]));
    const b = await sha256Hex(new Uint8Array([0xde, 0xad, 0xbe, 0xef]));
    expect(a).toBe(b);
  });

  it('known vector: empty input is the SHA-256 of empty string', async () => {
    const hash = await sha256Hex(new Uint8Array(0));
    expect(hash).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('known vector: "abc" SHA-256', async () => {
    const hash = await sha256Hex(new Uint8Array([97, 98, 99])); // 'abc'
    expect(hash).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('hashes a subarray view, not the whole backing buffer', async () => {
    const full = new Uint8Array([0, 0, 0, 97, 98, 99, 0, 0, 0]); // 'abc' at offset 3
    const sub = full.subarray(3, 6); // just 'abc'

    const subHash = await sha256Hex(sub);
    const standaloneHash = await sha256Hex(new Uint8Array([97, 98, 99]));

    expect(subHash).toBe(standaloneHash);
    // Must NOT equal hashing the full buffer
    const fullHash = await sha256Hex(full);
    expect(subHash).not.toBe(fullHash);
  });

  it('does not mutate the input', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const before = [...bytes];
    await sha256Hex(bytes);
    expect([...bytes]).toEqual(before);
  });
});
