/**
 * @file        src/handlers/flash/View.test.tsx
 * @purpose     Tests for the Flash View: renders header facts and a reanimate button; shows fallback.
 * @covers      src/handlers/flash/View.tsx
 * @spec        handler-flash spec (REQ-FL-4), blueprint §8.1
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { FlashView, SANDBOX_CHANNEL, SANDBOX_URL, parseSandboxMessage } from './View.tsx';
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

describe('FlashView sandbox', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
  });

  it('plays only inside an iframe with sandbox="allow-scripts" and never loads Ruffle in the page', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<FlashView decoded={DECODED} format={FORMAT} />);
    });
    await act(async () => {
      container.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const frame = container.querySelector('iframe');
    expect(frame?.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame?.getAttribute('src')).toBe(SANDBOX_URL);
    expect(document.querySelector('script[src*="ruffle"]')).toBeNull();
  });

  it('removes the frame on unmount', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<FlashView decoded={DECODED} format={FORMAT} />);
    });
    await act(async () => {
      container.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    act(() => root?.unmount());
    root = null;
    expect(container.querySelector('iframe')).toBeNull();
  });
});

describe('parseSandboxMessage', () => {
  it('accepts only the exact ready and status shapes', () => {
    expect(parseSandboxMessage({ channel: SANDBOX_CHANNEL, type: 'ready' })).toEqual({ type: 'ready' });
    expect(parseSandboxMessage({ channel: SANDBOX_CHANNEL, type: 'status', status: 'playing' })).toEqual({
      type: 'status',
      status: 'playing',
    });
    expect(parseSandboxMessage({ channel: SANDBOX_CHANNEL, type: 'ready', extra: 1 })).toBeNull();
    expect(parseSandboxMessage({ channel: SANDBOX_CHANNEL, type: 'status', status: 'navigate' })).toBeNull();
    expect(parseSandboxMessage({ channel: 'other', type: 'ready' })).toBeNull();
    expect(parseSandboxMessage('ready')).toBeNull();
    expect(parseSandboxMessage(null)).toBeNull();
  });
});
