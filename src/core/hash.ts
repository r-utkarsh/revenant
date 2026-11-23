/**
 * @file        src/core/hash.ts
 * @purpose     Computes SHA-256 of a byte array as a lowercase hex string, used for preservation reports and content addressing.
 * @layer       shared (pure: no I/O, no clock, no randomness; uses Web Crypto API)
 * @keyFunctions
 *   - sha256Hex(bytes): Promise<string>
 * @invariants  sha256Hex is deterministic; subarray views hash only their own bytes, not the whole backing buffer
 * @security    none (cryptographic hash, no secrets)
 * @tests       tests/core/hash.test.ts
 * @spec        §6, §7 (REQ-8)
 */

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // Extract exactly this view's bytes into a fresh ArrayBuffer (respects
  // byteOffset/byteLength) so subarray views hash only their own bytes,
  // not the entire backing buffer.
  const source = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as unknown as ArrayBuffer;
  const hashBuffer = await crypto.subtle.digest('SHA-256', source);
  const hashArray = new Uint8Array(hashBuffer);
  return [...hashArray].map((b) => b.toString(16).padStart(2, '0')).join('');
}
