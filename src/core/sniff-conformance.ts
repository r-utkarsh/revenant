// Sniff conformance helper — enforces REQ-3 (extension-only confidence cap).
//
// Only called from test files. Never imported by production code.
// Does not import vitest.

import type { Handler } from './types.ts';

const RANDOM_BYTES = 64;
const PADDED_SIZE = 4096;

export function sniffConformance(
  handler: Handler,
  formatId: string,
  magicBytes: Uint8Array,
): void {
  // Rule 1 — extension-only cap:
  // A probe with a matching extension but random bytes must not score > 0.6
  // for this formatId.
  const ext = handler.formats.find((f) => f.id === formatId)?.extensions[0];
  if (!ext) {
    throw new Error(`sniffConformance: formatId '${formatId}' not found in handler '${handler.id}'`);
  }

  const randomHead = new Uint8Array(RANDOM_BYTES);
  const randomTail = new Uint8Array(RANDOM_BYTES);
  crypto.getRandomValues(randomHead);
  crypto.getRandomValues(randomTail);

  const extProbe = {
    name: `dummy.${ext}`,
    size: RANDOM_BYTES,
    head: randomHead,
    tail: randomTail,
  };

  const extResults = handler.sniff(extProbe).filter((r) => r.formatId === formatId);
  for (const r of extResults) {
    if (r.confidence > 0.6) {
      throw new Error(
        `sniffConformance rule 1 violated: handler '${handler.id}' format '${formatId}' ` +
          `returned confidence ${r.confidence} from extension-only probe.`,
      );
    }
  }

  // Rule 2 — signature beats extension:
  // A probe with the magic bytes but a mismatched extension must still identify.
  const sigHead = new Uint8Array(PADDED_SIZE);
  sigHead.set(magicBytes, 0);
  const sigTail = new Uint8Array(PADDED_SIZE);
  sigTail.set(magicBytes.slice(0, Math.min(magicBytes.length, PADDED_SIZE)), 0);

  const sigProbe = {
    name: 'dummy.zzz',
    size: magicBytes.length,
    head: sigHead,
    tail: sigTail,
  };

  const sigResults = handler.sniff(sigProbe).filter((r) => r.formatId === formatId);
  if (sigResults.length === 0 || sigResults.every((r) => r.confidence <= 0)) {
    throw new Error(
      `sniffConformance rule 2 violated: handler '${handler.id}' format '${formatId}' ` +
        `did not recognise magic bytes on a mismatched extension probe.`,
    );
  }
}
