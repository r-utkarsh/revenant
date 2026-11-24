/**
 * @file        src/ui/Autopsy/index.test.tsx
 * @purpose     Tests for the Autopsy shell component: toe tag facts, confidence meter, Resurrect action.
 * @covers      src/ui/Autopsy/index.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { Autopsy } from './index.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Autopsy', () => {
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

  it('renders the toe tag facts, confidence meter and Resurrect action', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(
        <Autopsy
          filename="bbs-art.ans"
          sizeBytes={1234}
          sha256="abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcde"
          formatId="ansi"
          confidence={0.9}
          evidence={['SAUCE magic', 'title: bbs-art']}
        />,
      );
    });

    expect(container.textContent).toContain('bbs-art.ans');
    expect(container.textContent).toContain('Resurrect');
    expect(container.textContent).toContain('abcdefab'); // short sha prefix
  });

  it('invokes onResurrect when the Resurrect button is clicked', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    let resurrected = false;
    await act(async () => {
      root = createRoot(container);
      root.render(
        <Autopsy
          filename="bbs-art.ans"
          sizeBytes={1234}
          sha256="abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcde"
          formatId="ansi"
          confidence={0.9}
          evidence={['SAUCE magic', 'title: bbs-art']}
          onResurrect={() => {
            resurrected = true;
          }}
        />,
      );
    });

    const resurrect = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Resurrect',
    );
    expect(resurrect).not.toBeNull();
    await act(async () => {
      resurrect?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(resurrected).toBe(true);
  });
});
