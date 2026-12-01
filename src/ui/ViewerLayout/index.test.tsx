/**
 * @file        src/ui/ViewerLayout/index.test.tsx
 * @purpose     Tests for the ViewerLayout shell: header with product title and tagline, children slot,
 *              footer. Isolates stage content from page chrome.
 * @covers      src/ui/ViewerLayout/index.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { ViewerLayout } from './index.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ViewerLayout', () => {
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

  it('renders the product title and tagline', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<ViewerLayout>stage content</ViewerLayout>);
    });

    expect(container.textContent).toContain('Revenant');
    expect(container.textContent).toContain('Watch it walk again');
  });

  it('renders the children slot inside the content area', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(
        <ViewerLayout>
          <section aria-label="Drop a dead file">stage content</section>
        </ViewerLayout>,
      );
    });

    const labelled = container.querySelector('[aria-label="Drop a dead file"]');
    expect(labelled).not.toBeNull();
    expect(labelled?.textContent).toContain('stage content');
  });

  it('footer states the privacy promise and explains it, including the opt-in note exception', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<ViewerLayout>stage content</ViewerLayout>);
    });

    const footer = container.querySelector('footer');
    expect(footer?.querySelector('p')?.textContent).toBe('Files never leave the browser.');
    const summary = footer?.querySelector('details > summary');
    expect(summary?.textContent?.trim()).toBe('What this means');
    const explainer = footer?.querySelector('details')?.textContent ?? '';
    expect(explainer).toContain('never uploaded');
    expect(explainer).toContain('/api/note');
    expect(explainer).toContain('That metadata leaves your browser.');
    // In-app explainer only: no links that navigate away.
    expect(footer?.querySelector('a')).toBeNull();
  });
});
