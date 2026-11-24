/**
 * @file        src/App.test.tsx
 * @purpose     Tests for the App shell: Onboarding beats first, then DropZone before a file is chosen, then Autopsy.
 * @covers      src/App.tsx
 * @spec        blueprint §12 (B1 design system and shell, B2 reanimation/gallery/onboarding), .kiro/steering/design-system.md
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

  const clickThroughOnboarding = async (): Promise<void> => {
    for (let i = 0; i < 3; i += 1) {
      const buttons = container.querySelectorAll('button');
      const primary = buttons[buttons.length - 1] as HTMLButtonElement;
      await act(async () => {
        primary.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    }
  };

  it('starts on the Onboarding beats and completes into the DropZone', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<App />);
    });

    expect(container.textContent).toContain('The bits survived');
    expect(container.textContent).not.toContain('Resurrect');

    await clickThroughOnboarding();

    expect(container.textContent).toContain('Drop the deceased here');
    expect(container.textContent).not.toContain('The bits survived');
  });

  it('renders the DropZone stage and not the Autopsy before a file is chosen', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<App />);
    });

    await clickThroughOnboarding();

    expect(container.querySelector('[aria-label="Drop a dead file"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Resurrect');
  });

  it('chooses a file in DropZone, renders Autopsy, then Reanimate on Resurrect', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<App />);
    });

    await clickThroughOnboarding();

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    const file = new File([''], 'bbs-art.ans');
    Object.defineProperty(input, 'files', { value: [file] });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(container.textContent).toContain('bbs-art.ans');
    expect(container.textContent).toContain('Resurrect');

    const resurrect = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Resurrect',
    );
    expect(resurrect).not.toBeNull();
    await act(async () => {
      resurrect?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.textContent).toContain('DECEASED');
    expect(container.textContent).toContain('Skip sequence');
  });
});
