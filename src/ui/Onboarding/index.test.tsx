/**
 * @file        src/ui/Onboarding/index.test.tsx
 * @purpose     Tests for the Onboarding beats: first-beat copy, forward/back navigation, completion.
 * @covers      src/ui/Onboarding/index.tsx
 * @spec        blueprint §12 (B2 reanimation, gallery, onboarding), .kiro/steering/design-system.md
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

  it('renders the first beat with its copy', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<Onboarding />);
    });

    expect(container.textContent).toContain('The bits survived');
    expect(container.textContent).toContain('alive');
  });

  it('advances beats and completes via Begin, calling onDone once', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    let done = 0;
    await act(async () => {
      root = createRoot(container);
      root.render(<Onboarding onDone={() => done += 1} />);
    });

    expect(container.textContent).toContain('The bits survived');
    await act(async () => {
      const next = container.querySelectorAll('button')[1];
      next?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.textContent).toContain('Drop a dead file');
    await act(async () => {
      const next = container.querySelectorAll('button')[1];
      next?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.textContent).toContain('Runs in your browser');
    let begin: HTMLButtonElement | undefined;
    await act(async () => {
      const buttons = container.querySelectorAll('button');
      begin = buttons[buttons.length - 1] as HTMLButtonElement;
      begin.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(begin?.textContent).toContain('Begin');
    expect(done).toBe(1);
  });
});
