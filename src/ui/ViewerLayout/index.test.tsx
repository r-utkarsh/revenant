/**
 * @file        src/ui/ViewerLayout/index.test.tsx
 * @purpose     Tests for the crypt shell: wordmark, step progress, Morgue button, the privacy promise
 *              and its in-app "What this means" explainer (including the opt-in note exception).
 * @covers      src/ui/ViewerLayout/index.tsx
 * @spec        blueprint §12 (B1 design system and shell), DESIGN.md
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
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
  });

  const render = async (element: React.ReactElement): Promise<void> => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(element);
    });
  };

  it('renders the wordmark and the children slot', async () => {
    await render(
      <ViewerLayout>
        <section aria-label="Drop a dead file">stage content</section>
      </ViewerLayout>,
    );
    expect(container.querySelector('header')?.textContent).toContain('Revenant');
    expect(container.querySelector('[aria-label="Drop a dead file"]')?.textContent).toBe('stage content');
  });

  it('marks the current step and the finished ones', async () => {
    await render(<ViewerLayout stage="autopsy" />);
    const steps = Array.from(container.querySelectorAll('[aria-label="Progress"] li'));
    expect(steps.map((s) => s.textContent)).toEqual(['Welcome', 'Drop', 'Autopsy', 'Reanimate', 'Viewer']);
    expect(steps[2]?.getAttribute('aria-current')).toBe('step');
    expect(steps.filter((s) => s.getAttribute('aria-current') === 'step')).toHaveLength(1);
  });

  it('shows the Morgue count and opens the Morgue', async () => {
    let opened = 0;
    await render(<ViewerLayout stage="drop" morgueCount={3} onOpenMorgue={() => (opened += 1)} />);
    const morgue = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Morgue · 3');
    await act(async () => {
      morgue?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(opened).toBe(1);
  });

  it('explains the privacy promise in-app, including the opt-in note exception', async () => {
    await render(<ViewerLayout />);
    const promise = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Files never leave the browser');
    expect(promise?.getAttribute('aria-expanded')).toBe('false');
    const panel = container.querySelector('[aria-label="What this means"]') as HTMLElement;
    expect(panel.hidden).toBe(true);
    await act(async () => {
      promise?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(promise?.getAttribute('aria-expanded')).toBe('true');
    expect(panel.hidden).toBe(false);
    expect(panel.textContent).toContain('never uploaded');
    expect(panel.textContent).toContain('/api/note');
    expect(panel.textContent).toContain('That metadata leaves your browser.');
    // In-app explainer only: no links that navigate away.
    expect(container.querySelector('a')).toBeNull();
  });
});
