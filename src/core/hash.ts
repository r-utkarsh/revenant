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
  // Copy exactly this view's bytes (respects byteOffset/byteLength) so subarray views hash only
  // their own bytes. Pass a Uint8Array, not an ArrayBuffer: Node 20's WebCrypto rejects an
  // ArrayBuffer from the jsdom test realm, while a typed-array view works in every runtime.
  const source = bytes.slice();
  const hashBuffer = await crypto.subtle.digest('SHA-256', source);
  const hashArray = new Uint8Array(hashBuffer);
  return [...hashArray].map((b) => b.toString(16).padStart(2, '0')).join('');
}
