/**
 * @file        src/ui/flow/intake.ts
 * @purpose     File intake pipeline: probes the chosen File, hashes it, identifies candidates
 *              and picks a sensible default handler before the Autopsy is rendered.
 * @layer       ui/flow (browser File I/O only; no network, no persistence)
 * @keyFunctions
 *   - intakeFile(file: File): Promise<Intake>
 * @invariants  Bytes are read once, kept in memory only; oversized files reject before reading;
 *              the chosen candidate is deterministic (auto-selected, else the only candidate).
 * @security    Rejects >64 MB via core probeFile; filenames pass through core sanitiseFilename;
 *              no network, no worker transfer happens here.
 * @tests       src/ui/flow/intake.test.ts
 * @spec        blueprint §12 (B1 shell wiring), core-identify REQ-3
 */

import type { FileProbe, SniffResult } from '../../core/types.ts';
import { RevenantError } from '../../core/types.ts';
import { probeFile } from '../../core/probe.ts';
import { sha256Hex } from '../../core/hash.ts';
import { identify, type IdentifyResult } from '../../core/identify.ts';
import '../../handlers/index.ts';

export type Candidate = SniffResult & { handlerId: string };

export interface ChosenFormat {
  handlerId: string;
  formatId: string;
  confidence: number;
  evidence: string[];
}

export interface Intake {
  filename: string;
  sizeBytes: number;
  sha256: string;
  probe: FileProbe;
  bytes: Uint8Array;
  candidates: Candidate[];
  chosen: ChosenFormat | null;
}

function toChosen(candidate: Candidate): ChosenFormat {
  return {
    handlerId: candidate.handlerId,
    formatId: candidate.formatId,
    confidence: candidate.confidence,
    evidence: candidate.evidence,
  };
}

/** Picks a default candidate only when core identification auto-selected one (≥0.85, weak runner-up). */
export function defaultChosen(result: IdentifyResult): ChosenFormat | null {
  const { candidates, autoSelected } = result;
  if (autoSelected === null) {
    return null;
  }
  const match = candidates.find((c) => c.handlerId === autoSelected);
  return match ? toChosen(match) : null;
}

/** A 0-byte file has nothing to identify or resurrect, so intake refuses it before the Autopsy. */
export class EmptyFileError extends RevenantError {
  constructor() {
    super('UNSUPPORTED', 'the file is empty (0 bytes)');
    this.name = 'EmptyFileError';
  }
}

/**
 * Reads the file once into memory, builds the core probe, hashes the exact bytes and
 * runs identification against the registered handlers. `onStep(n)` reports n finished steps
 * (1 = probed, 2 = hashed, 3 = identified) for the drop zone's reading state.
 * Throws EmptyFileError for a 0-byte file and RevenantError('TOO_LARGE') above 64 MB.
 */
export async function intakeFile(file: File, onStep?: (done: number) => void): Promise<Intake> {
  if (file.size === 0) throw new EmptyFileError();
  const probe = await probeFile(file);
  onStep?.(1);
  const bytes = new Uint8Array(await file.arrayBuffer());
  // The size is checked again on the bytes actually read (a File can change after it was picked).
  if (bytes.length === 0) throw new EmptyFileError();
  const sha256 = await sha256Hex(bytes);
  onStep?.(2);
  const result = identify(probe);
  onStep?.(3);

  return {
    filename: probe.name,
    sizeBytes: probe.size,
    sha256,
    probe,
    bytes,
    candidates: result.candidates,
    chosen: defaultChosen(result),
  };
}
