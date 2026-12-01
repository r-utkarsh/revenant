/**
 * @file        src/handlers/flash/View.test.tsx
 * @purpose     Tests for the Flash View: renders header facts and a reanimate button; shows fallback.
 * @covers      src/handlers/flash/View.tsx
 * @spec        handler-flash spec (REQ-FL-4), blueprint §8.1
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { FLASH_MESSAGES, FlashView, SANDBOX_CHANNEL, SANDBOX_URL, parseSandboxMessage } from './View.tsx';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { SwfPayload } from './decode.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FORMAT: FormatInfo = { id: 'swf', name: 'Flash movie', software: 'Flash', extensions: ['swf'] };
const DECODED: Decoded<SwfPayload> = {
  payload: {
    bytes: new Uint8Array([70, 87, 83, 6]),
    signature: 'FWS',
    version: 6,
    uncompressedLength: 4,
    bodyStatus: 'ok',
    frameCount: 1,
    frameRate: 12,
  },
  facts: {},
  fidelity: 'partial',
  losses: [],
};
const CORRUPT: Decoded<SwfPayload> = {
  payload: { bytes: new Uint8Array([67, 87, 83, 6, 97, 0, 0, 0]), signature: 'CWS', version: 6, uncompressedLength: 97, bodyStatus: 'corrupt' },
  facts: {},
  fidelity: 'partial',
  losses: ['the compressed SWF body is corrupt (zlib stream is truncated or invalid), so the movie cannot be played'],
};

/** Delivers a message as if it came from the sandbox frame (opaque origin "null"). */
function fromFrame(frame: HTMLIFrameElement, data: unknown, origin = 'null'): void {
  window.dispatchEvent(new MessageEvent('message', { data, origin, source: frame.contentWindow }));
}

describe('FlashView', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
  });

  it('renders the stage size, the SWF version and a reanimate button, and no sandbox notice yet', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    const withStage: Decoded<SwfPayload> = {
      ...DECODED,
      payload: { ...DECODED.payload, frameSize: { xMin: 0, xMax: 8000, yMin: 0, yMax: 6000 } },
    };
    await act(async () => {
      root = createRoot(container);
      root.render(<FlashView decoded={withStage} format={FORMAT} />);
    });
    expect(container.textContent).toContain('Stage 400 × 300 · SWF version 6');
    expect(container.querySelector('button')?.textContent).toBe('Click to reanimate');
    expect(container.textContent).not.toContain(FLASH_MESSAGES.playing);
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
    // Autoplay is delegated so the one click in the app also starts audio; nothing else is allowed.
    expect(frame?.getAttribute('allow')).toBe('autoplay');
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

describe('FlashView states', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
  });

  async function mount(decoded: Decoded<SwfPayload>): Promise<void> {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<FlashView decoded={decoded} format={FORMAT} />);
    });
  }

  async function clickPlay(): Promise<HTMLIFrameElement> {
    await act(async () => {
      container.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const frame = container.querySelector('iframe');
    if (!frame) throw new Error('no sandbox frame');
    return frame;
  }

  it('corrupt body: shows the corrupt-file message and never offers or mounts the player', async () => {
    await mount(CORRUPT);
    expect(container.querySelector('[role=alert]')?.textContent).toBe(FLASH_MESSAGES.corruptCws);
    expect(container.querySelector('button')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.textContent).not.toContain(FLASH_MESSAGES.playing);
    expect(container.textContent).not.toContain(FLASH_MESSAGES.unavailable);
  });

  it('shows the sandbox notice only after the frame reports the movie loaded', async () => {
    await mount(DECODED);
    expect(container.textContent).not.toContain(FLASH_MESSAGES.playing);
    const frame = await clickPlay();
    expect(container.querySelector('[role=status]')?.textContent).toBe(FLASH_MESSAGES.loading);

    await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'ready' }));
    expect(container.textContent).not.toContain(FLASH_MESSAGES.playing);

    await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'status', status: 'playing' }, 'https://evil.example'));
    expect(container.textContent).not.toContain(FLASH_MESSAGES.playing);

    await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'status', status: 'playing' }));
    expect(container.querySelector('[role=status]')?.textContent).toBe(FLASH_MESSAGES.playing);
    expect(container.querySelector('iframe')).toBe(frame);
  });

  it('player could not start: removes the frame, says so, hides the sandbox notice and offers a retry', async () => {
    await mount(DECODED);
    const frame = await clickPlay();
    await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'status', status: 'unavailable' }));
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('[role=alert]')?.textContent).toBe(FLASH_MESSAGES.unavailable);
    expect(container.textContent).not.toContain(FLASH_MESSAGES.playing);
    expect(container.querySelector('button')?.textContent).toBe('Try the player again');
  });

  it('movie failed in Ruffle: shows the playback error, distinct from the start failure', async () => {
    await mount(DECODED);
    const frame = await clickPlay();
    await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'ready' }));
    await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'status', status: 'error' }));
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('[role=alert]')?.textContent).toBe(FLASH_MESSAGES.error);
    expect(FLASH_MESSAGES.error).not.toBe(FLASH_MESSAGES.unavailable);
  });

  async function playing(): Promise<HTMLIFrameElement> {
    await mount(DECODED);
    const frame = await clickPlay();
    await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'ready' }));
    return frame;
  }
  const tick = (ms: number): Promise<void> =>
    act(async () => {
      vi.advanceTimersByTime(ms);
    });
  const alertText = (): string | null => container.querySelector('[role=alert]')?.textContent ?? null;

  it('stuck script: says the movie froze when pongs stop, then that Ruffle stopped the script', async () => {
    vi.useFakeTimers();
    try {
      const frame = await playing();
      await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'status', status: 'playing' }));
      // A healthy player answers each ping: no message.
      for (let i = 1; i <= 3; i += 1) {
        await tick(1000);
        await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'pong', n: i }));
      }
      expect(alertText()).toBeNull();
      await tick(3000);
      expect(alertText()).toBe(FLASH_MESSAGES.frozen);
      // A pong from another origin does not count.
      await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'pong', n: 9 }, 'https://evil.example'));
      expect(alertText()).toBe(FLASH_MESSAGES.frozen);
      await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'pong', n: 10 }));
      expect(alertText()).toBe(FLASH_MESSAGES.stopped);
      expect(container.querySelector('[role=status]')?.textContent).toBe(FLASH_MESSAGES.playing);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stuck script before "playing": the freeze is shown while the player is still loading', async () => {
    vi.useFakeTimers();
    try {
      const frame = await playing();
      await tick(3000);
      expect(alertText()).toBe(FLASH_MESSAGES.frozen);
      await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'pong', n: 3 }));
      await act(async () => fromFrame(frame, { channel: SANDBOX_CHANNEL, type: 'status', status: 'playing' }));
      expect(alertText()).toBe(FLASH_MESSAGES.stopped);
    } finally {
      vi.useRealTimers();
    }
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
    expect(parseSandboxMessage({ channel: SANDBOX_CHANNEL, type: 'pong', n: 3 })).toEqual({ type: 'pong', n: 3 });
    expect(parseSandboxMessage({ channel: SANDBOX_CHANNEL, type: 'pong', n: -1 })).toBeNull();
    expect(parseSandboxMessage({ channel: SANDBOX_CHANNEL, type: 'pong', n: 1.5 })).toBeNull();
    expect(parseSandboxMessage({ channel: SANDBOX_CHANNEL, type: 'pong', n: '1' })).toBeNull();
    expect(parseSandboxMessage({ channel: SANDBOX_CHANNEL, type: 'pong', n: 1, x: 2 })).toBeNull();
  });
});
