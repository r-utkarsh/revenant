/**
 * @file        src/handlers/images/View.test.tsx
 * @purpose     Tests for the images View: canvas dimensions, accessible label, pixelated style and
 *              zoom controls.
 * @covers      src/handlers/images/View.tsx
 * @spec        handler-images spec (REQ-IM-6), blueprint §8.5
 */

import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { ImageView } from './View.tsx';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { ImageRgba } from './decode.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no 2D canvas; return null like a browser without canvas support so the View takes its
// guarded path instead of jsdom printing "Not implemented" errors.
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterAll(() => {
  vi.restoreAllMocks();
});

const FORMAT: FormatInfo = {
  id: 'pcx',
  name: 'PCX image',
  software: 'PC Paintbrush',
  extensions: ['pcx'],
};

const DECODED: Decoded<ImageRgba> = {
  payload: {
    width: 4,
    height: 2,
    data: new Uint8Array(4 * 2 * 4).fill(0x7c),
  },
  facts: { width: 4, height: 2 },
  fidelity: 'full',
  losses: [],
};

describe('ImageView', () => {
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

  it('renders a pixelated canvas with the image dimensions', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<ImageView decoded={DECODED} format={FORMAT} />);
    });

    const canvas = container.querySelector('canvas');
    expect(canvas).not.toBeNull();
    expect(canvas?.width).toBe(4);
    expect(canvas?.height).toBe(2);
    expect(canvas?.getAttribute('aria-label')).toContain('4 by 2');
    expect(canvas?.style.imageRendering).toBe('pixelated');
  });

  it('offers zoom levels and marks the active one', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<ImageView decoded={DECODED} format={FORMAT} />);
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    expect(buttons.map((b) => b.textContent)).toEqual(['1×', '2×', '8×', 'Fit']);
    expect(buttons[3]?.getAttribute('aria-pressed')).toBe('true');

    await act(async () => {
      buttons[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(buttons[2]?.getAttribute('aria-pressed')).toBe('true');
    expect(buttons[3]?.getAttribute('aria-pressed')).toBe('false');
    // 8× of a 4 px wide image is 32 px, with sharp pixels.
    expect(container.querySelector('canvas')?.style.width).toBe('32px');
    // Colours are counted from the decoded pixels: this image has exactly one.
    expect(container.textContent).toContain('Colours used · 1');
  });
});
