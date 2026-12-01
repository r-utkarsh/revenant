/**
 * @file        src/ui/Onboarding/index.test.tsx
 * @purpose     Tests for the welcome screen: promise, phases, supported families, Begin.
 * @covers      src/ui/Onboarding/index.tsx
 * @spec        DESIGN.md (01 Onboarding)
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { Onboarding } from './index.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Onboarding', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
  });

  it('states the promise, the three phases and only the families this build reads', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<Onboarding />);
    });
    expect(container.querySelector('h1')?.textContent).toBe('Drop a dead file.Watch it walk again.');
    for (const phase of ['Identify', 'Resurrect', 'Preserve']) expect(container.textContent).toContain(phase);
    expect(container.textContent).toContain('dBASE · SYLK');
    // Lotus WK1 is deferred, so the welcome screen must not promise it.
    expect(container.textContent).not.toContain('Lotus');
    expect(container.textContent).toContain('No uploads. No accounts. No analytics.');
  });

  it('calls onDone once from Begin', async () => {
    let done = 0;
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<Onboarding onDone={() => (done += 1)} />);
    });
    const begin = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Begin');
    await act(async () => {
      begin?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      begin?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(done).toBe(1);
  });
});
