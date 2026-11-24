/**
 * @file        src/App.test.tsx
 * @purpose     Tests for the App shell: renders the DropZone stage and not the Autopsy before a file is chosen.
 * @covers      src/App.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import App from './App.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('App', () => {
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

  it('renders the DropZone stage and not the Autopsy before a file is chosen', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<App />);
    });

    expect(container.querySelector('[aria-label="Drop a dead file"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Resurrect');
  });
});
