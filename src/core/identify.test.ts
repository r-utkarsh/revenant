import { describe, it, expect, beforeEach } from 'vitest';
import { RevenantError } from './types.ts';
import { identify } from './identify.ts';
import type { FileProbe, Handler } from './types.ts';
import { register, reset } from './registry.ts';

const uid = (base: string) => `${base}-${Math.random().toString(36).slice(2)}`;

function probeWith(partial: Partial<FileProbe>): FileProbe {
  return {
    name: partial.name ?? 'test.bin',
    size: partial.size ?? 0,
    head: partial.head ?? new Uint8Array(0),
    tail: partial.tail ?? new Uint8Array(0),
  };
}

function sniffHandler(conf: number, evidence?: string[]): Handler {
  const id = uid('sniffer');
  return {
    id,
    formats: [{ id, name: id, software: 'Stub', extensions: [id] }],
    sniff: () => (conf > 0 ? [{ formatId: id, confidence: conf, evidence: evidence ?? [] }] : []),
    decode: async () => {
      throw new RevenantError('UNSUPPORTED', 'stub');
    },
    View: () => null,
    exporters: [],
  };
}

function emptyHandler(): Handler {
  const id = uid('empty-matcher');
  return {
    id,
    formats: [{ id, name: id, software: 'Stub', extensions: ['bin'] }],
    sniff: () => [],
    decode: async () => {
      throw new RevenantError('UNSUPPORTED', 'stub');
    },
    View: () => null,
    exporters: [],
  };
}

beforeEach(() => reset());

describe('identify.ts', () => {
  describe('ranking', () => {
    it('sorts candidates by confidence descending', () => {
      const strong = sniffHandler(0.9);
      const mid = sniffHandler(0.7);
      const weak = sniffHandler(0.4);
      register(strong);
      register(mid);
      register(weak);

      const result = identify(probeWith({ name: 'x.bin', size: 10 }));

      expect(result.candidates.map((c) => c.confidence)).toEqual([0.9, 0.7, 0.4]);
    });

    it('breaks equal-confidence ties by handlerId ascending', () => {
      const zzz = sniffHandler(0.8);
      const aaa = sniffHandler(0.8);
      const mmm = sniffHandler(0.8);
      register(zzz);
      register(aaa);
      register(mmm);

      const result = identify(probeWith({ name: 'x.bin', size: 10 }));

      const ids = result.candidates.map((c) => c.handlerId);
      expect(ids).toEqual([...ids].sort());
    });

    it('is deterministic across repeated calls', () => {
      const a = sniffHandler(0.7);
      const b = sniffHandler(0.7);
      register(a);
      register(b);

      const first = identify(probeWith({ name: 'x.bin', size: 10 }));
      const second = identify(probeWith({ name: 'x.bin', size: 10 }));

      expect(first.candidates.map((c) => c.handlerId)).toEqual(second.candidates.map((c) => c.handlerId));
    });

    it('includes all results including sub-0.5 when at least one >= 0.5', () => {
      const strong = sniffHandler(0.9);
      const weak = sniffHandler(0.3);
      register(strong);
      register(weak);

      const result = identify(probeWith({ name: 'x.bin', size: 10 }));

      expect(result.candidates.map((c) => c.handlerId)).toEqual([strong.id, weak.id]);
    });

    it('returns empty candidates when nothing reaches 0.5', () => {
      const weakA = sniffHandler(0.4);
      const weakB = sniffHandler(0.5 - 1e-9);
      register(weakA);
      register(weakB);

      const result = identify(probeWith({ name: 'x.bin', size: 10 }));

      expect(result.candidates).toEqual([]);
      expect(result.autoSelected).toBeNull();
    });

    it('returns empty candidates for empty file with no matching handlers', () => {
      register(emptyHandler());

      const result = identify(probeWith({ size: 0 }));
      expect(result.candidates).toEqual([]);
      expect(result.autoSelected).toBeNull();
    });

    it('returns empty candidates for seeded random bytes with no signature matcher', () => {
      register(emptyHandler());
      const bytes = new Uint8Array(64);
      crypto.getRandomValues(bytes);

      const result = identify(probeWith({ name: 'random.bin', size: bytes.length, head: bytes, tail: bytes }));
      expect(result.candidates).toEqual([]);
      expect(result.autoSelected).toBeNull();
    });
  });

  describe('auto-select', () => {
    it('pre-selects top when confidence >= 0.85 and no runner-up', () => {
      const top = sniffHandler(0.9);
      register(top);

      expect(identify(probeWith({ name: 'x.bin', size: 10 })).autoSelected).toBe(top.id);
    });

    it('pre-selects top when confidence >= 0.85 and runner-up <= 0.5', () => {
      const top = sniffHandler(0.9);
      const runner = sniffHandler(0.5);
      register(top);
      register(runner);

      expect(identify(probeWith({ name: 'x.bin', size: 10 })).autoSelected).toBe(top.id);
    });

    it('does not pre-select when runner-up is above 0.5', () => {
      const top = sniffHandler(0.9);
      const runner = sniffHandler(0.51);
      register(top);
      register(runner);

      expect(identify(probeWith({ name: 'x.bin', size: 10 })).autoSelected).toBeNull();
    });

    it('does not pre-select when top is below 0.85', () => {
      const top = sniffHandler(0.84);
      const runner = sniffHandler(0.1);
      register(top);
      register(runner);

      expect(identify(probeWith({ name: 'x.bin', size: 10 })).autoSelected).toBeNull();
    });
  });

  describe('candidate shape', () => {
    it('each candidate carries formatId, confidence, evidence, handlerId', () => {
      const h = sniffHandler(0.9, ['magic match']);
      register(h);

      const result = identify(probeWith({ name: 'x.bin', size: 10 }));

      expect(result.candidates).toHaveLength(1);
      const c = result.candidates[0];
      expect(c.formatId).toBe(h.id);
      expect(c.confidence).toBe(0.9);
      expect(c.evidence).toEqual(['magic match']);
      expect(c.handlerId).toBe(h.id);
    });
  });
});
