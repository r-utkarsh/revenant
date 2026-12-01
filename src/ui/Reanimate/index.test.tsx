/**
 * @file        src/ui/Reanimate/index.test.tsx
 * @purpose     Tests for the Reanimate shell component: status stamp + completion callback.
 * @covers      src/ui/Reanimate/index.tsx
 * @spec        blueprint §12 (B2 reanimation, gallery, onboarding), .kiro/steering/design-system.md
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { Reanimate } from './index.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Reanimate', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
    }
    container?.remove();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = null;
  });

  it('renders the file identity and the current status', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<Reanimate filename="bbs-art.ans" status="DECEASED" />);
    });

    expect(container.textContent).toContain('bbs-art.ans');
    expect(container.textContent).toContain('DECEASED');
  });

  it('invokes onDone when the player skips the sequence', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    let done = false;
    const onDone = (): void => {
      done = true;
    };
    await act(async () => {
      root = createRoot(container);
      root.render(<Reanimate filename="bbs-art.ans" status="DECEASED" onDone={onDone} />);
    });

    const button = container.querySelector('button');
    expect(button).not.toBeNull();
    await act(async () => {
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(done).toBe(true);
  });

  it('flips the stamp to REVENANT and finishes on its own, calling onDone once', async () => {
    vi.useFakeTimers();
    try {
      container = document.createElement('div');
      document.body.appendChild(container);
      let calls = 0;
      await act(async () => {
        root = createRoot(container);
        root.render(<Reanimate filename="x.ans" autoAdvanceMs={1000} onDone={() => (calls += 1)} />);
      });
      expect(container.textContent).toContain('DECEASED');
      await act(async () => {
        vi.advanceTimersByTime(600);
      });
      expect(container.textContent).toContain('REVENANT');
      await act(async () => {
        vi.advanceTimersByTime(400);
      });
      expect(calls).toBe(1);
      await act(async () => {
        container.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(calls).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
