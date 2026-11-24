/**
 * @file        src/handlers/tracker/wav.ts
 * @purpose     Minimal deterministic WAV encoder for mono 16-bit PCM rendered from tracker modules.
 * @layer       handlers/tracker (pure: no I/O, no clock, no randomness)
 * @keyFunctions
 *   - encodeWavPcm16Mono(samples: Int16Array, sampleRate: number): Uint8Array
 * @invariants  Output is a well-formed RIFF/WAVE PCM16 mono file; same input → same bytes.
 * @security    No metadata beyond the WAV header; bounded by the caller's render caps.
 * @tests       src/handlers/tracker/exporters.test.ts
 * @spec        handler-tracker spec (REQ-TR-5), blueprint §8.3
 */

/** Encodes 16-bit mono PCM samples as a RIFF/WAVE file. */
export function encodeWavPcm16Mono(samples: Int16Array, sampleRate: number): Uint8Array {
  const dataBytes = samples.length * 2;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);

  const writeAscii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) {
      out[offset + i] = text.charCodeAt(i);
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < samples.length; i += 1) {
    view.setInt16(44 + i * 2, samples[i] ?? 0, true);
  }
  return out;
}
