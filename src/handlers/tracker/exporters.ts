/**
 * @file        src/handlers/tracker/exporters.ts
 * @purpose     Tracker embalm exports: rendered WAV and deterministic metadata JSON.
 * @layer       handlers/tracker (pure: no I/O; Blob only at the Exporter interface edge)
 * @keyFunctions
 *   - wavExporter: Exporter<TrackerModule>
 *   - metadataExporter: Exporter<TrackerModule>
 * @invariants  WAV bytes are the rendered payload; metadata JSON is deterministic and sorted.
 * @security    No user ids, no scripts, no HTML; metadata contains only decoded module facts.
 * @tests       src/handlers/tracker/exporters.test.ts
 * @spec        handler-tracker spec (REQ-TR-5), blueprint §8.3
 */

import type { Decoded, Exporter } from '../../core/types.ts';
import type { TrackerModule } from './decode.ts';

export function toMetadataJson(decoded: Decoded<TrackerModule>): string {
  const mod = decoded.payload;
  return JSON.stringify(
    {
      title: mod.title,
      channels: mod.channels,
      patternCount: mod.patternCount,
      orderCount: mod.orderCount,
      durationSeconds: Number(mod.durationSeconds.toFixed(2)),
      samples: mod.samples.map((s) => ({ name: s.name, length: s.length })),
      facts: decoded.facts,
      fidelity: decoded.fidelity,
      losses: decoded.losses,
    },
    null,
    2,
  );
}

export const wavExporter: Exporter<TrackerModule> = {
  id: 'wav',
  label: 'WAV audio',
  mime: 'audio/wav',
  extension: 'wav',
  async run(decoded: Decoded<TrackerModule>): Promise<Blob> {
    return new Blob([decoded.payload.wav as BlobPart], { type: 'audio/wav' });
  },
};

export const metadataExporter: Exporter<TrackerModule> = {
  id: 'metadata-json',
  label: 'Metadata JSON',
  mime: 'application/json',
  extension: 'json',
  async run(decoded: Decoded<TrackerModule>): Promise<Blob> {
    return new Blob([toMetadataJson(decoded)], { type: 'application/json' });
  },
};

export const trackerExporters: Exporter<TrackerModule>[] = [wavExporter, metadataExporter];
