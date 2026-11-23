import type React from 'react';

export interface FileProbe {
  name: string;
  size: number;
  head: Uint8Array; // first 4096 bytes
  tail: Uint8Array; // last 4096 bytes (SAUCE, TGA footer)
}

export interface FormatInfo {
  id: string; // 'swf', 'wk1', 'mod', 'ansi', 'pcx', 'tga'
  name: string; // 'Macromedia Flash movie'
  software: string; // original software
  era?: [number, number]; // years in common use; omit rather than guess
  endOfLife?: string; // short, citable fact; omit if unsure
  extensions: string[]; // lowercase, no dot
}

export interface SniffResult {
  formatId: string;
  confidence: number; // 0..1, rules in section 7
  evidence: string[]; // human-readable, shown in the Autopsy
}

export type Fidelity = 'full' | 'partial' | 'degraded';

export interface DecodeContext {
  signal: AbortSignal;
  progress(fraction: number, note?: string): void;
  filename: string;
}

export interface Decoded<P> {
  payload: P; // structured-clone friendly unless needsMainThread
  facts: Record<string, string | number>; // toe tag and report
  fidelity: Fidelity;
  losses: string[]; // what was not recovered, in plain words
}

export interface Exporter<P> {
  id: string;
  label: string; // 'PNG image', 'CSV (sheet 1)'
  mime: string;
  extension: string;
  run(decoded: Decoded<P>): Promise<Blob>;
}

export interface Handler<P = unknown> {
  readonly id: string; // 'flash', 'spreadsheet', ...
  readonly formats: FormatInfo[];
  readonly needsMainThread?: boolean;
  sniff(probe: FileProbe): SniffResult[]; // sync, cheap, never throws
  decode(bytes: Uint8Array, ctx: DecodeContext): Promise<Decoded<P>>;
  View: React.ComponentType<{ decoded: Decoded<P>; format: FormatInfo }>;
  exporters: Exporter<P>[];
}

export class RevenantError extends Error {
  constructor(
    public code: 'CORRUPT' | 'UNSUPPORTED' | 'TOO_LARGE' | 'ABORTED',
    message: string,
  ) {
    super(message);
    this.name = 'RevenantError';
  }
}

export interface PreservationReport {
  tool: { name: 'Revenant'; version: string };
  generatedAt: string; // ISO 8601
  source: { filename: string; size: number; sha256: string };
  identification: { formatId: string; confidence: number; evidence: string[] };
  handler: { id: string; libraries: { name: string; version: string }[] };
  fidelity: Fidelity;
  losses: string[];
  facts: Record<string, string | number>;
  exports: { label: string; mime: string; sha256: string }[];
}

/** Input to buildReport: everything needed for a report, metadata only. */
export interface ReportInput {
  filename: string;
  size: number;
  sha256: string;
  formatId: string;
  confidence: number;
  evidence: string[];
  handlerId: string;
  libraries: { name: string; version: string }[];
  fidelity: Fidelity;
  losses: string[];
  facts: Record<string, string | number>;
  exports: { label: string; mime: string; sha256: string }[];
}
