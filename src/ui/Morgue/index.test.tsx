/**
 * @file        src/ui/Morgue/index.test.tsx
 * @purpose     Tests for the Morgue drawer: metadata-only history list and Clear action.
 * @covers      src/ui/Morgue/index.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { Morgue } from './index.tsx';
import type { MorgueEntry } from '../../core/morgue.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENTRY: MorgueEntry = {
  id: '11111111-1111-1111-1111-111111111111',
  name: 'bbs-art.ans',
  size: 1234,
  sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcde',
  formatId: 'ansi',
  timestamp: 1760000000000,
};

describe('Morgue', () => {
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

  it('renders the empty state when there are no entries', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<Morgue entries={[]} />);
    });

    expect(container.textContent).toContain('No dead files');
  });

  it('renders metadata-only entries and a Clear action', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<Morgue entries={[ENTRY]} />);
    });

    expect(container.textContent).toContain('bbs-art.ans');
    expect(container.textContent).toContain('Clear');
  });
});
