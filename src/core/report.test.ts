/**
 * @file        src/core/report.test.ts
 * @purpose     Tests for PreservationReport building and JSON download.
 * @covers      src/core/report.ts
 */

import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import { buildReport, downloadReportJson } from './report.ts';
import type { ReportInput } from './types.ts';

const SHA256 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function makeInput(overrides: Partial<ReportInput> = {}): ReportInput {
  return {
    filename: 'sample.swf',
    size: 1234,
    sha256: SHA256,
    formatId: 'swf',
    confidence: 0.9,
    evidence: ['FWS magic', 'version byte'],
    handlerId: 'flash',
    libraries: [{ name: 'Ruffle', version: '1.0.0' }],
    fidelity: 'full',
    losses: [],
    facts: { frames: 100, version: 8 },
    exports: [{ label: 'HTML snippet', mime: 'text/html', sha256: SHA256 }],
    ...overrides,
  };
}

describe('buildReport', () => {
  it('builds a valid PreservationReport', () => {
    const report = buildReport(makeInput());

    expect(report.tool).toEqual({ name: 'Revenant', version: expect.any(String) });
    expect(report.generatedAt).toMatch(/\d{4}-\d{2}-\d{2}T/);
    expect(report.source).toEqual({
      filename: 'sample.swf',
      size: 1234,
      sha256: SHA256,
    });
    expect(report.identification).toEqual({
      formatId: 'swf',
      confidence: 0.9,
      evidence: ['FWS magic', 'version byte'],
    });
    expect(report.handler).toEqual({
      id: 'flash',
      libraries: [{ name: 'Ruffle', version: '1.0.0' }],
    });
    expect(report.fidelity).toBe('full');
    expect(report.losses).toEqual([]);
    expect(report.facts).toEqual({ frames: 100, version: 8 });
    expect(report.exports).toHaveLength(1);
  });

  it('contains no file bytes or decoded payload', () => {
    const report = buildReport(makeInput());
    const json = JSON.stringify(report);
    expect(json).not.toContain('bytes');
    expect(json).not.toContain('payload');
  });

  it('sanitises filename', () => {
    const report = buildReport(makeInput({ filename: 'evil\u202Ename.swf' }));
    expect(report.source.filename).toBe('evilname.swf');
  });

  it('caps facts at MAX_FACTS', () => {
    const facts: Record<string, string | number> = {};
    for (let i = 0; i < 100; i++) {
      facts[`key${i}`] = `value${i}`;
    }
    const report = buildReport(makeInput({ facts }));
    expect(Object.keys(report.facts).length).toBeLessThanOrEqual(50);
  });

  it('caps evidence, losses, libraries', () => {
    const input = makeInput({
      evidence: Array(30).fill('e'),
      losses: Array(30).fill('l'),
      libraries: Array(30).fill({ name: 'n', version: 'v' }),
    });
    const report = buildReport(input);
    expect(report.identification.evidence).toHaveLength(20);
    expect(report.losses).toHaveLength(20);
    expect(report.handler.libraries).toHaveLength(20);
  });

  it('sanitises facts values', () => {
    // U+202E (bidi override) is stripped; U+2022 (bullet) is kept.
    const report = buildReport(
      makeInput({ facts: { key: 'value\u2022with\u202Ebidi' } }),
    );
    expect(report.facts.key).toBe('value\u2022withbidi');
  });
});

describe('downloadReportJson', () => {
  let appendChildSpy: MockInstance;
  let removeChildSpy: MockInstance;
  let clickSpy: MockInstance;
  let createObjectURLMock: MockInstance;
  let revokeObjectURLMock: MockInstance;

  beforeEach(() => {
    createObjectURLMock = vi.fn(() => 'blob:mock');
    revokeObjectURLMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectURLMock,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectURLMock,
      configurable: true,
      writable: true,
    });
    appendChildSpy = vi.spyOn(document.body, 'appendChild');
    removeChildSpy = vi.spyOn(document.body, 'removeChild');
    // Mock the click so jsdom does not attempt navigation ("Not implemented: navigation").
    clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates blob, clicks anchor, revokes URL', () => {
    const report = buildReport(makeInput());
    downloadReportJson(report);

    expect(createObjectURLMock).toHaveBeenCalled();
    expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock');
    expect(appendChildSpy).toHaveBeenCalled();
    expect(removeChildSpy).toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalled();
  });
});
