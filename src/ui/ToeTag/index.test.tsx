/**
 * @file        src/ui/ToeTag/index.test.tsx
 * @purpose     Tests for the ToeTag shell component: file identity + status stamp rendering.
 * @covers      src/ui/ToeTag/index.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { ToeTag } from './index.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ToeTag', () => {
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

  it('renders the file identity and the DECEASED status stamp', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(
        <ToeTag filename="bbs-art.ans" formatId="ansi" status="DECEASED" />,
      );
    });

    expect(container.textContent).toContain('bbs-art.ans');
    expect(container.textContent).toContain('DECEASED');
  });
});
