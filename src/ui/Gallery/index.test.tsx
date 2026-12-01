/**
 * @file        src/ui/Gallery/index.test.tsx
 * @purpose     Tests for the Gallery shell: exhumed samples grid and empty state.
 * @covers      src/ui/Gallery/index.tsx
 * @spec        blueprint §12 (B2 reanimation, gallery, onboarding), .kiro/steering/design-system.md
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { Gallery } from './index.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Gallery', () => {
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

  it('renders the empty state when no samples are exhumed', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<Gallery items={[]} />);
    });

    expect(container.textContent).toContain('No dead files exhumed');
  });

  it('renders sample cards for exhumed files', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(
        <Gallery
          items={[
            { id: 'a', name: 'bbs-art.ans', formatId: 'ansi' },
            { id: 'b', name: 'jingle.mod', formatId: 'tracker' },
          ]}
        />,
      );
    });

    expect(container.textContent).toContain('bbs-art.ans');
    expect(container.textContent).toContain('jingle.mod');
  });
});
