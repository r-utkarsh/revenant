/**
 * @file        src/ui/DropZone/index.test.tsx
 * @purpose     Tests for the DropZone shell component: product copy, file input, accessible region.
 * @covers      src/ui/DropZone/index.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { DropZone } from './index.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('DropZone', () => {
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

  it('renders the product copy and a file input', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<DropZone />);
    });

    expect(container.textContent).toContain('Drop the deceased');
    const input = container.querySelector('input[type="file"]');
    expect(input).not.toBeNull();
  });
});
