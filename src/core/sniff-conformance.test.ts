import { describe, it, expect } from 'vitest';
import type { Handler, FileProbe, SniffResult } from './types.ts';
import { sniffConformance } from './sniff-conformance.ts';

function makeHandler(
  id: string,
  formatId: string,
  sniffImpl: (probe: FileProbe) => SniffResult[],
): Handler {
  return {
    id,
    formats: [{ id: formatId, name: id, software: 'Stub', extensions: [id] }],
    sniff: sniffImpl,
    decode: async () => {
      throw new Error('stub');
    },
    View: () => null,
    exporters: [],
  };
}

const MAGIC = new Uint8Array([0x46, 0x57, 0x53]); // FWS

describe('sniffConformance', () => {
  it('passes for a compliant handler (extension cap + signature beats extension)', () => {
    const h = makeHandler('good', 'good', (p) => {
      // Extension only: never above 0.6 with random bytes
      if (p.name.endsWith('.good') && p.size === 64) {
        return [{ formatId: 'good', confidence: 0.5, evidence: ['extension hint'] }];
      }
      // Magic bytes recognised even with wrong extension
      if (
        p.head[0] === 0x46 &&
        p.head[1] === 0x57 &&
        p.head[2] === 0x53
      ) {
        return [{ formatId: 'good', confidence: 0.9, evidence: ['FWS magic'] }];
      }
      return [];
    });

    expect(() => sniffConformance(h, 'good', MAGIC)).not.toThrow();
  });

  it('throws when extension alone scores above 0.6 (rule 1)', () => {
    const h = makeHandler('ext-only', 'ext-only', (p) => {
      if (p.name.endsWith('.ext-only')) {
        return [{ formatId: 'ext-only', confidence: 0.7, evidence: ['extension'] }];
      }
      return [];
    });

    expect(() => sniffConformance(h, 'ext-only', MAGIC)).toThrow(
      /rule 1 violated/,
    );
  });

  it('throws when magic bytes are ignored on wrong extension (rule 2)', () => {
    const h = makeHandler('no-sig', 'no-sig', (p) => {
      if (p.name.endsWith('.no-sig')) {
        return [{ formatId: 'no-sig', confidence: 0.6, evidence: ['extension'] }];
      }
      return []; // ignores magic bytes
    });

    expect(() => sniffConformance(h, 'no-sig', MAGIC)).toThrow(
      /rule 2 violated/,
    );
  });

  it('throws when formatId is not in handler.formats', () => {
    const h = makeHandler('other', 'other', () => []);
    expect(() => sniffConformance(h, 'unknown', MAGIC)).toThrow(/not found/);
  });
});
