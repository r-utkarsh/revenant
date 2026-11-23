/**
 * Smoke tests for src/core — exercises real code through the vitest worker pool
 * (tinypool backs vitest's test runner, so a green run confirms the pool works).
 *
 * These are not exhaustive handler tests; they verify the contracts from §6 and §7
 * and act as a baseline that must stay green before every spec task.
 */

import { describe, it, expect } from 'vitest';
import { RevenantError } from './types.ts';
import { register, getHandler, getAllHandlers } from './registry.ts';
import { identify } from './identify.ts';
import { sha256Hex } from './hash.ts';
import { probeFile } from './probe.ts';
import type { Handler, FileProbe, SniffResult } from './types.ts';

// ---------------------------------------------------------------------------
// RevenantError
// ---------------------------------------------------------------------------

describe('RevenantError', () => {
  it('carries the code and message', () => {
    const e = new RevenantError('CORRUPT', 'bad header');
    expect(e.code).toBe('CORRUPT');
    expect(e.message).toBe('bad header');
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(RevenantError);
    expect(e.name).toBe('RevenantError');
  });

  it('supports every code variant', () => {
    const codes = ['CORRUPT', 'UNSUPPORTED', 'TOO_LARGE', 'ABORTED'] as const;
    for (const code of codes) {
      expect(new RevenantError(code, 'x').code).toBe(code);
    }
  });
});

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

describe('registry', () => {
  // Build a minimal valid stub handler for registration tests.
  function makeStubHandler(id: string): Handler {
    return {
      id,
      formats: [{ id, name: 'Stub', software: 'StubSoft', extensions: ['stb'] }],
      sniff: (): SniffResult[] => [],
      decode: async () => {
        throw new RevenantError('UNSUPPORTED', 'stub');
      },
      View: () => null,
      exporters: [],
    };
  }

  it('registers and retrieves a handler', () => {
    const h = makeStubHandler('smoke-stub-' + Math.random().toString(36).slice(2));
    register(h);
    expect(getHandler(h.id)).toBe(h);
  });

  it('getAllHandlers includes registered handler', () => {
    const h = makeStubHandler('smoke-stub-' + Math.random().toString(36).slice(2));
    register(h);
    expect(getAllHandlers()).toContain(h);
  });

  it('throws on duplicate id', () => {
    const id = 'smoke-dup-' + Math.random().toString(36).slice(2);
    register(makeStubHandler(id));
    expect(() => register(makeStubHandler(id))).toThrow();
  });
});

// ---------------------------------------------------------------------------
// identify — confidence rules from §7
// ---------------------------------------------------------------------------

describe('identify', () => {
  function probeWith(partial: Partial<FileProbe>): FileProbe {
    return {
      name: partial.name ?? 'test.bin',
      size: partial.size ?? 0,
      head: partial.head ?? new Uint8Array(0),
      tail: partial.tail ?? new Uint8Array(0),
    };
  }

  it('returns empty candidates for a truly empty file with no handlers returning hits', () => {
    // With no handlers registered that would match an empty file,
    // candidates should be empty (nothing at or above 0.5 threshold).
    const result = identify(probeWith({ size: 0 }));
    // All registered handlers return [] for an empty probe or confidence < 0.5,
    // so the stub handlers above return [] from sniff — result is deterministic.
    expect(result.autoSelected).toBeNull();
  });

  it('auto-selects when top >= 0.85 and runner-up <= 0.5', () => {
    const highId = 'smoke-high-' + Math.random().toString(36).slice(2);
    const lowId = 'smoke-low-' + Math.random().toString(36).slice(2);

    // Handler that returns 0.9 for a specific probe name
    const highHandler: Handler = {
      id: highId,
      formats: [{ id: highId, name: 'High', software: 'H', extensions: ['hgh'] }],
      sniff: (p) => p.name === 'trigger.hgh'
        ? [{ formatId: highId, confidence: 0.9, evidence: ['magic match'] }]
        : [],
      decode: async () => { throw new RevenantError('UNSUPPORTED', 'stub'); },
      View: () => null,
      exporters: [],
    };

    // Handler that returns 0.4 (below auto-select runner-up threshold)
    const lowHandler: Handler = {
      id: lowId,
      formats: [{ id: lowId, name: 'Low', software: 'L', extensions: ['low'] }],
      sniff: (p) => p.name === 'trigger.hgh'
        ? [{ formatId: lowId, confidence: 0.4, evidence: ['extension only'] }]
        : [],
      decode: async () => { throw new RevenantError('UNSUPPORTED', 'stub'); },
      View: () => null,
      exporters: [],
    };

    register(highHandler);
    register(lowHandler);

    const result = identify(probeWith({ name: 'trigger.hgh', size: 100 }));
    expect(result.autoSelected).toBe(highId);
  });

  it('does not auto-select when runner-up is above 0.5', () => {
    const aId = 'smoke-aa-' + Math.random().toString(36).slice(2);
    const bId = 'smoke-bb-' + Math.random().toString(36).slice(2);

    const triggerName = 'ambiguous-' + Math.random().toString(36).slice(2) + '.bin';

    register({
      id: aId,
      formats: [{ id: aId, name: 'A', software: 'A', extensions: [] }],
      sniff: (p) => p.name === triggerName
        ? [{ formatId: aId, confidence: 0.9, evidence: [] }]
        : [],
      decode: async () => { throw new RevenantError('UNSUPPORTED', 'stub'); },
      View: () => null,
      exporters: [],
    });

    register({
      id: bId,
      formats: [{ id: bId, name: 'B', software: 'B', extensions: [] }],
      sniff: (p) => p.name === triggerName
        ? [{ formatId: bId, confidence: 0.6, evidence: [] }]  // above 0.5
        : [],
      decode: async () => { throw new RevenantError('UNSUPPORTED', 'stub'); },
      View: () => null,
      exporters: [],
    });

    const result = identify(probeWith({ name: triggerName, size: 100 }));
    expect(result.autoSelected).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// sha256Hex
// ---------------------------------------------------------------------------

describe('sha256Hex', () => {
  it('returns a 64-char lowercase hex string', async () => {
    const hash = await sha256Hex(new Uint8Array([1, 2, 3]));
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is deterministic', async () => {
    const a = await sha256Hex(new Uint8Array([0xde, 0xad, 0xbe, 0xef]));
    const b = await sha256Hex(new Uint8Array([0xde, 0xad, 0xbe, 0xef]));
    expect(a).toBe(b);
  });

  it('known vector: empty input is the SHA-256 of empty string', async () => {
    const hash = await sha256Hex(new Uint8Array(0));
    expect(hash).toBe('e3b0c44298fc1c149afbf4c8996fb924' + '27ae41e4649b934ca495991b7852b855');
  });
});

// ---------------------------------------------------------------------------
// probeFile — size cap (runs in jsdom environment via vitest)
// ---------------------------------------------------------------------------

describe('probeFile', () => {
  it('throws TOO_LARGE for a file above 64 MB', async () => {
    // Mock a File whose .size reports over the limit without allocating real bytes.
    const bigFile = new File([], 'big.bin');
    Object.defineProperty(bigFile, 'size', { value: 64 * 1024 * 1024 + 1 });

    await expect(probeFile(bigFile)).rejects.toMatchObject({
      code: 'TOO_LARGE',
    });
  });

  it('returns a probe for a small file', async () => {
    const data = new Uint8Array([70, 87, 83, 1]); // FWS\x01
    // jsdom's Blob.slice().arrayBuffer() is not implemented; construct a File
    // using the global File/Blob from vitest's jsdom environment and patch
    // arrayBuffer onto the sliced blob so probeFile can read the bytes.
    // This tests the probe field extraction logic, not the Blob API.
    const file = new File([data.buffer], 'test.swf');

    // Patch Blob.prototype.arrayBuffer if not present (jsdom 24 gap)
    if (typeof Blob.prototype.arrayBuffer !== 'function') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- jsdom shim
      (Blob.prototype as any).arrayBuffer = async function (): Promise<ArrayBuffer> {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = reject;
          reader.readAsArrayBuffer(this);
        });
      };
    }

    const probe = await probeFile(file);

    expect(probe.name).toBe('test.swf');
    expect(probe.size).toBe(4);
    expect(probe.head[0]).toBe(70); // 'F'
    expect(probe.head[1]).toBe(87); // 'W'
    expect(probe.head[2]).toBe(83); // 'S'
  });

  it('never yields confidence above 0.6 from extension alone — contract rule', () => {
    // This is a property test on the §7 rule: no handler may return > 0.6 from
    // extension alone. We verify it holds for all currently-registered handlers
    // by probing with a file whose bytes give no signal (all zeros) but whose
    // extension matches a registered format.
    const handlers = getAllHandlers();
    const zeroes = new Uint8Array(16);
    for (const handler of handlers) {
      for (const fmt of handler.formats) {
        for (const ext of fmt.extensions) {
          const probe: FileProbe = {
            name: 'dummy.' + ext,
            size: 16,
            head: zeroes,
            tail: zeroes,
          };
          const results = handler.sniff(probe);
          for (const r of results) {
            expect(r.confidence).toBeLessThanOrEqual(0.6);
          }
        }
      }
    }
  });
});
