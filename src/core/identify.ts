import type { FileProbe, SniffResult } from './types.ts';
import { getAllHandlers } from './registry.ts';

export interface IdentifyResult {
  candidates: (SniffResult & { handlerId: string })[];
  autoSelected: string | null; // handlerId or null if user must pick
}

const AUTO_SELECT_THRESHOLD = 0.85;
const AUTO_SELECT_RUNNER_UP_MAX = 0.5;
const UNIDENTIFIED_THRESHOLD = 0.5;

export function identify(probe: FileProbe): IdentifyResult {
  const handlers = getAllHandlers();
  const raw: (SniffResult & { handlerId: string })[] = [];

  for (const handler of handlers) {
    const results = handler.sniff(probe);
    for (const r of results) {
      raw.push({ ...r, handlerId: handler.id });
    }
  }

  // Sort descending by confidence
  const candidates = raw.sort((a, b) => b.confidence - a.confidence);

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
