/**
 * @file        src/ui/Reanimate/index.test.tsx
 * @purpose     Tests for the reanimation sequence: tag facts, the DECEASED to REVENANT stamp (announced),
 *              finishing on its own once, and no controls that could block or restart it.
 * @covers      src/ui/Reanimate/index.tsx
 * @spec        blueprint §12 (B2 reanimation), DESIGN.md (06 Reanimation sequence)
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { Reanimate, REVEAL_MS, SEQUENCE_MS } from './index.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Reanimate', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
  });

  it('keeps the whole sequence, wipe included, under the 1.6 s motion budget', () => {
    expect(SEQUENCE_MS + REVEAL_MS).toBeLessThan(1600);
  });

  it('shows the tag facts, flips the stamp through aria-live and calls onDone once', async () => {
    vi.useFakeTimers();
    try {
      container = document.createElement('div');
      document.body.appendChild(container);
      let calls = 0;
      await act(async () => {
        root = createRoot(container);
        root.render(
          <Reanimate filename="x.ans" sizeBytes={1232} verdict="ANSI/BBS art · 90%" autoAdvanceMs={1000} onDone={() => (calls += 1)} />,
        );
      });
      expect(container.textContent).toContain('x.ans');
      expect(container.textContent).toContain('1,232 bytes');
      expect(container.textContent).toContain('ANSI/BBS art · 90%');
      const stamp = container.querySelector('[role="status"]');
      expect(stamp?.getAttribute('aria-live')).toBe('polite');
      expect(stamp?.textContent).toBe('Deceased');
      await act(async () => {
        vi.advanceTimersByTime(750);
      });
      expect(container.querySelector('[role="status"]')?.textContent).toBe('Revenant');
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      expect(calls).toBe(1);
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(calls).toBe(1);
      // Nothing to press: the sequence never blocks input or waits for the user.
      expect(container.querySelector('button')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
