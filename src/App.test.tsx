/**
 * @file        src/App.test.tsx
 * @purpose     Tests for the App shell: Onboarding beats first, then DropZone, real file intake into
 *              Autopsy (name/size/sha/format), oversized-file handling, then Reanimate on Resurrect.
 * @covers      src/App.tsx
 * @spec        blueprint §12 (B1 design system and shell, B2 reanimation/gallery/onboarding), .kiro/steering/design-system.md
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import App from './App.tsx';
import { decodeSlk } from './handlers/spreadsheet/decode.ts';
import { RevenantError } from './core/types.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

  const renderApp = async (): Promise<void> => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<App />);
    });
  };

  const waitForSettled = async (): Promise<void> => {
    for (let i = 0; i < 100; i += 1) {
      const settled =
        container.querySelector('[aria-label="Autopsy"]') !== null ||
        container.querySelector('[role="alert"]') !== null;
      if (settled) {
        return;
      }
      await act(async () => {
        await new Promise((r) => setTimeout(r, 5));
      });
    }
    throw new Error('intake did not settle');
  };

  const waitForText = async (text: string): Promise<void> => {
    for (let i = 0; i < 100; i += 1) {
      if (container.textContent?.includes(text)) {
        return;
      }
      await act(async () => {
        await new Promise((r) => setTimeout(r, 5));
      });
    }
    throw new Error(`text not rendered: ${text}`);
  };

  const dropFile = async (file: File): Promise<void> => {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitForSettled();
  };

  it('starts on the Onboarding beats and completes into the DropZone', async () => {
    await renderApp();

    expect(container.textContent).toContain('The bits survived');
    expect(container.textContent).not.toContain('Resurrect');

    await clickThroughOnboarding();

    expect(container.textContent).toContain('Drop the deceased here');
    expect(container.textContent).not.toContain('The bits survived');
  });

  it('renders the DropZone stage and not the Autopsy before a file is chosen', async () => {
    await renderApp();
    await clickThroughOnboarding();

    expect(container.querySelector('[aria-label="Drop a dead file"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Resurrect');
  });

  it('identifies a dropped ANSI fixture and shows the real toe-tag facts', async () => {
    await renderApp();
    await clickThroughOnboarding();

    const bytes = readFileSync(resolve(process.cwd(), 'fixtures/ansi/bbs-art.ans'));
    await dropFile(new File([new Uint8Array(bytes)], 'bbs-art.ans'));

    expect(container.textContent).toContain('bbs-art.ans');
    expect(container.textContent).toContain('sha afd6a96e');
    expect(container.textContent).toContain('ansi');
    expect(container.textContent).toContain('90%');
    expect(container.textContent).toContain('SAUCE00');
    expect(container.textContent).toContain('Resurrect');
  });

  it('stays on the DropZone with an alert when the file is too large', async () => {
    await renderApp();
    await clickThroughOnboarding();

    const huge = new File([], 'huge.ans');
    Object.defineProperty(huge, 'size', { value: 65 * 1024 * 1024 });
    await dropFile(huge);

    expect(container.textContent).toContain('64 MB');
    expect(container.textContent).not.toContain('Resurrect');
  });

  it('enters Reanimate from the Autopsy of a recognised file', async () => {
    await renderApp();
    await clickThroughOnboarding();

    const bytes = readFileSync(resolve(process.cwd(), 'fixtures/ansi/bbs-art.ans'));
    await dropFile(new File([new Uint8Array(bytes)], 'bbs-art.ans'));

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

  it('decodes a SYLK file after the reanimation and renders the spreadsheet View', async () => {
    const decodeCalls: string[] = [];
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(
        <App
          decode={async (req) => {
            decodeCalls.push(req.handlerId);
            const controller = new AbortController();
            const decoded = await decodeSlk(req.bytes, {
              signal: controller.signal,
              progress: req.onProgress,
              filename: req.filename,
            });
            return { decoded, sha256: 'test-digest' };
          }}
        />,
      );
    });
    await clickThroughOnboarding();

    const bytes = readFileSync(resolve(process.cwd(), 'fixtures/spreadsheet/vendors.slk'));
    await dropFile(new File([new Uint8Array(bytes)], 'vendors.slk'));

    const candidate = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('slk'),
    );
    expect(candidate).not.toBeNull();
    await act(async () => {
      candidate?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const resurrect = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Resurrect',
    );
    expect(resurrect).not.toBeNull();
    await act(async () => {
      resurrect?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.textContent).toContain('DECEASED');

    const skip = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Skip sequence',
    );
    expect(skip).not.toBeNull();
    await act(async () => {
      skip?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForText('Ada Lovelace');

    expect(decodeCalls).toEqual(['spreadsheet']);
    expect(container.textContent).toContain('SYLK spreadsheet');
    expect(container.textContent).toContain('Ada Lovelace');
  });

  it('shows a generic decode error with a way back to the autopsy', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(
        <App
          decode={async () => {
            throw new RevenantError('CORRUPT', 'The file is damaged beyond decoding.');
          }}
        />,
      );
    });
    await clickThroughOnboarding();

    const bytes = readFileSync(resolve(process.cwd(), 'fixtures/ansi/bbs-art.ans'));
    await dropFile(new File([new Uint8Array(bytes)], 'bbs-art.ans'));

    const resurrect = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Resurrect',
    );
    await act(async () => {
      resurrect?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const skip = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Skip sequence',
    );
    await act(async () => {
      skip?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForText('The file is damaged beyond decoding.');

    expect(container.textContent).toContain('CORRUPT');

    const back = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Back to autopsy',
    );
    await act(async () => {
      back?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.textContent).toContain('Autopsy');
    expect(container.textContent).toContain('bbs-art.ans');
    expect(container.textContent).toContain('Resurrect');
  });
});
