import type { FileProbe, SniffResult } from './types.ts';
import { getAllHandlers } from './registry.ts';
import { sanitiseString } from './sanitise.ts';

export interface IdentifyResult {
  candidates: (SniffResult & { handlerId: string })[];
  autoSelected: string | null; // handlerId or null if user must pick
}

const AUTO_SELECT_THRESHOLD = 0.85;
const AUTO_SELECT_RUNNER_UP_MAX = 0.5;
const UNIDENTIFIED_THRESHOLD = 0.5;

/** Code-unit comparison — locale-independent and stable in every runtime. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function identify(probe: FileProbe): IdentifyResult {
  const handlers = getAllHandlers();
  const raw: (SniffResult & { handlerId: string })[] = [];

  for (const handler of handlers) {
    // One buggy sniff must not break identification for every other format.
    let results: SniffResult[];
    try {
      results = handler.sniff(probe);
    } catch {
      continue;
    }
    for (const r of results) {
      if (!Number.isFinite(r.confidence)) continue;
      // Empty and 1-byte files never produce a confident match (blueprint section 7).
      const confidence = probe.size < 2 ? Math.min(r.confidence, 0.4) : Math.min(1, Math.max(0, r.confidence));
      raw.push({
        formatId: r.formatId,
        confidence,
        // Evidence quotes file bytes (SAUCE title, sample names): strip control and bidi characters.
        evidence: r.evidence.slice(0, 16).map((e) => sanitiseString(String(e))),
        handlerId: handler.id,
      });
    }
  }

  // Confidence descending; ties broken by handlerId then formatId so the
  // ranking is deterministic across engines and insertion orders.
  const candidates = raw.sort(
    (a, b) =>
      b.confidence - a.confidence ||
      compareText(a.handlerId, b.handlerId) ||
      compareText(a.formatId, b.formatId),
  );

  let autoSelected: string | null = null;
  if (candidates.length > 0) {
    const top = candidates[0];
    const runnerUp = candidates[1];
    if (
      top.confidence >= AUTO_SELECT_THRESHOLD &&
      (runnerUp === undefined || runnerUp.confidence <= AUTO_SELECT_RUNNER_UP_MAX)
    ) {
      autoSelected = top.handlerId;
    }
  }

  // Filter out anything below the unidentified threshold for display, but keep all for Autopsy
  const identified = candidates.filter((c) => c.confidence >= UNIDENTIFIED_THRESHOLD);

  return {
    candidates: identified.length > 0 ? candidates : [],
    autoSelected,
  };
}
