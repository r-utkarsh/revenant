/**
 * @file        src/App.test.tsx
 * @purpose     Tests for the App flow: Welcome then the drop zone, real intake into the Autopsy
 *              (confident, pick, unidentified), oversized files refused, decoding that starts at
 *              Resurrect while the reanimation plays, decode errors, the Gallery and the Morgue drawer.
 * @covers      src/App.tsx
 * @spec        blueprint §12 (B1 shell, B2 reanimation/gallery/onboarding), DESIGN.md
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import App, { type AppProps } from './App.tsx';
import { decodeSlk } from './handlers/spreadsheet/decode.ts';
import { RevenantError } from './core/types.ts';
import { InMemoryMorgue } from './core/morgue.ts';
import { createExhibitCounter } from './ui/flow/exhibit-counter.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom does not implement window.scrollTo (it logs "Not implemented" on every call); the App scrolls to the top on each screen.
window.scrollTo = (() => undefined) as typeof window.scrollTo;

// jsdom 24 does not implement Blob.prototype.arrayBuffer(). Patch it once so
// intakeFile (which reads file.slice().arrayBuffer()) can read bytes in tests.
if (typeof Blob.prototype.arrayBuffer !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- jsdom shim for tests
  (Blob.prototype as any).arrayBuffer = async function (this: Blob): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = reject;
      reader.readAsArrayBuffer(this);
    });
  };
}

const fixture = (path: string): File => {
  const bytes = readFileSync(resolve(process.cwd(), 'fixtures', path));
  return new File([new Uint8Array(bytes)], path.split('/').pop() ?? path);
};

const slkDecode: NonNullable<AppProps['decode']> = async (req) => {
  const decoded = await decodeSlk(req.bytes, {
    signal: new AbortController().signal,
    progress: req.onProgress,
    filename: req.filename,
  });
  return { decoded, sha256: 'test-digest' };
};

describe('App', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
  });

  const renderApp = async (props: AppProps = {}): Promise<void> => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<App {...props} />);
    });
  };

  const button = (text: string | RegExp): HTMLButtonElement | undefined =>
    Array.from(container.querySelectorAll('button')).find((b) =>
      typeof text === 'string' ? b.textContent === text : text.test(b.textContent ?? ''),
    );

  const click = async (el: Element | null | undefined): Promise<void> => {
    expect(el, 'element to click').toBeTruthy();
    await act(async () => {
      el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  };

  const waitFor = async (check: () => boolean, label: string): Promise<void> => {
    for (let i = 0; i < 200; i += 1) {
      if (check()) return;
      await act(async () => {
        await new Promise((r) => setTimeout(r, 5));
      });
    }
    throw new Error(`timed out waiting for ${label}`);
  };

  const begin = async (): Promise<void> => {
    await click(button('Begin'));
  };

  const dropFile = async (file: File): Promise<void> => {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(
      () => container.querySelector('main[aria-label="Autopsy"]') !== null || container.querySelector('[role="alert"]') !== null,
      'intake',
    );
  };

  it('opens every new screen at the top of the page', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo');
    try {
      await renderApp();
      await begin();
      expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
      const afterBegin = scrollTo.mock.calls.length;
      await click(container.querySelector('button[aria-label="Exhume bbs-art.ans"]'));
      await waitFor(() => container.querySelector('main[aria-label="Autopsy"]') !== null, 'autopsy');
      expect(scrollTo.mock.calls.length).toBeGreaterThan(afterBegin);
      expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    } finally {
      scrollTo.mockRestore();
    }
  });
  it('starts on the Welcome screen and Begin opens the drop zone with the Gallery and Morgue', async () => {
    await renderApp();
    expect(container.querySelector('main[aria-label="Onboarding"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Drop the deceased here');
    await begin();
    expect(container.textContent).toContain('Drop the deceased here');
    expect(container.querySelector('[aria-label="Gallery"]')).not.toBeNull();
    expect(container.querySelector('aside[aria-label="Morgue"]')?.textContent).toContain('No dead files exhumed yet.');
    expect(container.querySelector('[aria-current="step"]')?.textContent).toBe('Drop');
  });

  it('identifies a dropped ANSI fixture confidently and shows the real toe-tag facts', async () => {
    await renderApp();
    await begin();
    await dropFile(fixture('ansi/bbs-art.ans'));
    expect(container.textContent).toContain('Carbon-dating complete.');
    expect(container.textContent).toContain('bbs-art.ans');
    expect(container.textContent).toContain('afd6a96e…');
    expect(container.textContent).toContain('ANSI/BBS art (ANSI)');
    expect(container.textContent).toContain('90%');
    expect(container.textContent).toContain('SAUCE00');
    expect(button('Resurrect')).toBeTruthy();
  });

  it('refuses a file over 64 MB at the drop zone, in plain words', async () => {
    await renderApp();
    await begin();
    const huge = new File([], 'huge.ans');
    Object.defineProperty(huge, 'size', { value: 65 * 1024 * 1024 });
    await dropFile(huge);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'That file is larger than 64 MB. Revenant keeps everything in memory, so it stops there.',
    );
    expect(button(/^Resurrect/)).toBeUndefined();
    expect(button('Try another file')).toBeTruthy();
  });

  it('says plainly when nothing can be identified', async () => {
    await renderApp();
    await begin();
    const noise = new Uint8Array(4096).map((_, i) => (i * 7919 + 13) % 251);
    await dropFile(new File([noise], 'noise.bin'));
    expect(container.textContent).toContain('Nothing here is confident enough to name.');
    expect(button(/^Resurrect/)).toBeUndefined();
  });

  it('starts the reanimation with a DECEASED stamp after Resurrect', async () => {
    await renderApp({ reanimateMs: 0, decode: slkDecode });
    await begin();
    await dropFile(fixture('ansi/bbs-art.ans'));
    await click(button('Resurrect'));
    expect(container.querySelector('main[aria-label="Reanimate"]')).not.toBeNull();
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Deceased');
  });

  it('asks for a pick below 85%, decodes during the reanimation and renders the spreadsheet', async () => {
    const decodeCalls: string[] = [];
    await renderApp({
      reanimateMs: 10,
      decode: async (req) => {
        decodeCalls.push(req.handlerId);
        return slkDecode(req);
      },
    });
    await begin();
    await dropFile(fixture('spreadsheet/vendors.slk'));
    expect(container.textContent).toContain('Which dead format is it?');
    expect(button('Resurrect')?.disabled).toBe(true);
    await click(container.querySelector('input[type="radio"]'));
    await click(button('Resurrect as SYLK'));
    // The decode starts at Resurrect, not after the sequence.
    expect(decodeCalls).toEqual(['spreadsheet']);
    await waitFor(() => container.textContent?.includes('Ada Lovelace') ?? false, 'spreadsheet view');
    expect(container.querySelector('main[aria-label="Revenant viewer"]')?.textContent).toContain('SYLK spreadsheet');
    // The Morgue got a metadata-only entry.
    await waitFor(() => button('Morgue · 1') !== undefined, 'morgue entry');
  });

  it('shows the decode error with its code and a way back to the Autopsy', async () => {
    await renderApp({
      reanimateMs: 10,
      decode: async () => {
        throw new RevenantError('CORRUPT', 'The file is damaged beyond decoding.');
      },
    });
    await begin();
    await dropFile(fixture('ansi/bbs-art.ans'));
    await click(button('Resurrect'));
    await waitFor(() => container.textContent?.includes('The file is damaged beyond decoding.') ?? false, 'decode error');
    expect(container.textContent).toContain('CODE · CORRUPT');
    await click(button('Back to Autopsy'));
    expect(container.querySelector('main[aria-label="Autopsy"]')).not.toBeNull();
    expect(container.textContent).toContain('bbs-art.ans');
  });

  it('exhumes a Gallery sample through the normal intake', async () => {
    await renderApp();
    await begin();
    await click(container.querySelector('button[aria-label="Exhume bbs-art.ans"]'));
    await waitFor(() => container.querySelector('main[aria-label="Autopsy"]') !== null, 'autopsy');
    expect(container.textContent).toContain('afd6a96e…');
  });

  it('rejects a 0-byte file at intake instead of opening the Autopsy', async () => {
    await renderApp({ exhibits: createExhibitCounter(null) });
    await begin();
    await dropFile(new File([], 'empty.ans'));
    expect(container.querySelector('main[aria-label="Autopsy"]')).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'That file is empty (0 bytes). There is nothing to identify or resurrect.',
    );
    expect(button('Try another file')).toBeTruthy();
  });

  it('numbers exhibits 001, 002 independent of the Morgue: no 051 cap, no repeat after Clear', async () => {
    const morgue = new InMemoryMorgue();
    for (let i = 0; i < 60; i += 1) {
      await morgue.add({ id: `old-${i}`, name: `old-${i}.bin`, size: 1, sha256: '0'.repeat(64), formatId: 'pcx', timestamp: 1000 + i });
    }
    await renderApp({ morgue, exhibits: createExhibitCounter(null) });
    await begin();
    await waitFor(() => button('Morgue · 50') !== undefined, 'pruned morgue');
    await dropFile(fixture('ansi/bbs-art.ans'));
    expect(container.textContent).toContain('Exhibit 001');
    await click(button('Exhume another'));
    await click(button('Morgue · 50'));
    await click(button('Clear the Morgue'));
    await waitFor(() => button('Morgue · 0') !== undefined, 'cleared morgue');
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await dropFile(fixture('ansi/bbs-art.ans'));
    expect(container.textContent).toContain('Exhibit 002');
  });

  it('opens the Morgue drawer from the header and closes it with Escape', async () => {
    await renderApp();
    await begin();
    await click(button('Morgue · 0'));
    expect(container.querySelector('[role="dialog"][aria-label="Morgue"]')).not.toBeNull();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
});
