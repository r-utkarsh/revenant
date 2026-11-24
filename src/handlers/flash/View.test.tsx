/**
 * @file        src/handlers/flash/View.test.tsx
 * @purpose     Tests for the Flash View: renders header facts and a reanimate button; shows fallback.
 * @covers      src/handlers/flash/View.tsx
 * @spec        handler-flash spec (REQ-FL-4), blueprint §8.1
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { FlashView } from './View.tsx';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { SwfPayload } from './decode.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FORMAT: FormatInfo = { id: 'swf', name: 'Flash movie', software: 'Flash', extensions: ['swf'] };
const DECODED: Decoded<SwfPayload> = {
  payload: { bytes: new Uint8Array([70, 87, 83, 6]), signature: 'FWS', version: 6, uncompressedLength: 4, frameCount: 1, frameRate: 12 },
  facts: {},
  fidelity: 'partial',
  losses: [],
};

describe('FlashView', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
  });

  it('renders header facts and a reanimate button', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<FlashView decoded={DECODED} format={FORMAT} />);
    });
    expect(container.textContent).toContain('FWS');
    expect(container.textContent).toContain('6');
    expect(container.querySelector('button')?.textContent).toContain('Ruffle');
  });
});
