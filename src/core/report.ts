/**
 * @file        src/core/report.ts
 * @purpose     Builds a PreservationReport from decode results and triggers JSON download.
 * @layer       shared (pure; downloadReportJson uses DOM only)
 * @keyFunctions
 *   - buildReport(input): PreservationReport
 *   - downloadReportJson(report): void
 * @invariants  Report contains metadata only: no file bytes, no decoded payload.
 * @security    All file-derived strings are sanitised and capped before inclusion.
 * @tests       src/core/report.test.ts
 * @spec        §6, §9 (REQ-8, REQ-9)
 */

import type { PreservationReport, ReportInput } from './types.ts';
import { sanitiseString, sanitiseFilename } from './sanitise.ts';

const DEFAULT_VERSION = '0.1.0';
const MAX_FACTS = 50;
const MAX_EVIDENCE = 20;
const MAX_LOSSES = 20;
const MAX_LIBRARIES = 20;

/**
 * Builds a PreservationReport. Sanitises all file-derived strings (filename,
 * facts, evidence, losses) and caps array lengths. No file bytes or decoded
 * payload are included.
 */
export function buildReport(input: ReportInput): PreservationReport {
  const version =
    typeof import.meta.env.VITE_APP_VERSION === 'string'
      ? import.meta.env.VITE_APP_VERSION
      : DEFAULT_VERSION;

  return {
    tool: { name: 'Revenant', version },
    generatedAt: new Date().toISOString(),
    source: {
      filename: sanitiseFilename(input.filename),
      size: input.size,
      sha256: input.sha256,
    },
    identification: {
      formatId: input.formatId,
      confidence: input.confidence,
      evidence: input.evidence
        .slice(0, MAX_EVIDENCE)
        .map((e) => sanitiseString(e)),
    },
    handler: {
      id: input.handlerId,
      libraries: input.libraries.slice(0, MAX_LIBRARIES).map((l) => ({
        name: sanitiseString(l.name, 128),
        version: sanitiseString(l.version, 64),
      })),
    },
    fidelity: input.fidelity,
    losses: input.losses.slice(0, MAX_LOSSES).map((l) => sanitiseString(l, 256)),
    facts: capFacts(input.facts),
    exports: input.exports.map((e) => ({
      label: sanitiseString(e.label, 128),
      mime: sanitiseString(e.mime, 64),
      sha256: e.sha256,
    })),
  };
}

/** Cap facts object: truncate values, limit entry count. */
function capFacts(facts: Record<string, string | number>): Record<string, string | number> {
  const result: Record<string, string | number> = {};
  let count = 0;
  for (const [key, value] of Object.entries(facts)) {
    if (count >= MAX_FACTS) break;
    result[sanitiseString(key, 128)] =
      typeof value === 'string' ? sanitiseString(value, 512) : value;
    count++;
  }
  return result;
}

/**
 * Triggers a JSON file download of the report. Creates a blob URL, clicks a
 * hidden anchor, then revokes the URL. Sanitises the download filename.
 */
export function downloadReportJson(report: PreservationReport): void {
  const json = JSON.stringify(report, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const filename = sanitiseFilename(
    `${report.source.filename}.report.json`,
  ) || 'revenant-report.json';

  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
