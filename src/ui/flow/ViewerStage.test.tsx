/**
 * @file        src/ui/flow/ViewerStage.test.tsx
 * @purpose     Tests for the viewer stage: progress, decode error with back action, handler View
 *              rendering with facts/losses, and unknown-handler fallback.
 * @covers      src/ui/flow/ViewerStage.tsx
 * @spec        blueprint §12 (B1 shell wiring), handler contract ("View renders Decoded<Grid>")
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ViewerStage } from './ViewerStage.tsx';
import { decodeSlk } from '../../handlers/spreadsheet/decode.ts';
import type { Decoded } from '../../core/types.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VENDORS = readFileSync(resolve(process.cwd(), 'fixtures/spreadsheet/vendors.slk'));

async function decodedVendors(): Promise<Decoded<unknown>> {
  const controller = new AbortController();
  const decoded = await decodeSlk(VENDORS, {
    signal: controller.signal,
    progress: (): void => {},
    filename: 'vendors.slk',
  });
  return decoded as Decoded<unknown>;
}

describe('ViewerStage', () => {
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

  const render = async (element: React.ReactElement): Promise<void> => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(element);
    });
  };

  it('shows decode progress while no payload exists', async () => {
    await render(
      <ViewerStage
        filename="vendors.slk"
        chosen={{ handlerId: 'spreadsheet', formatId: 'slk', confidence: 0.8, evidence: [] }}
        decoded={null}
        progress={0.42}
        error={null}
      />,
    );

    expect(container.textContent).toContain('vendors.slk');
    expect(container.textContent).toContain('42%');
    expect(container.textContent).toContain('Reanimating');
  });

  it('renders the handler View, facts and losses once decoded', async () => {
    await render(
      <ViewerStage
        filename="vendors.slk"
        chosen={{ handlerId: 'spreadsheet', formatId: 'slk', confidence: 0.8, evidence: [] }}
        decoded={await decodedVendors()}
        progress={1}
        error={null}
      />,
    );

    expect(container.textContent).toContain('SYLK spreadsheet');
    expect(container.textContent).toContain('Ada Lovelace');
    // vendors.slk has no formula (E) fields, so only the formatting loss applies.
    expect(container.textContent).toContain('formatting dropped');
    expect(container.querySelector('table')).not.toBeNull();
  });

  it('renders a generic error with a back action when decode fails', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    let wentBack = false;
    await act(async () => {
      root = createRoot(container);
      root.render(
        <ViewerStage
          filename="broken.ans"
          chosen={{ handlerId: 'ansi', formatId: 'ansi', confidence: 0.9, evidence: [] }}
          decoded={null}
          progress={0}
          error={{ code: 'CORRUPT', message: 'The file is damaged beyond decoding.' }}
          onBack={() => {
            wentBack = true;
          }}
        />,
      );
    });

    expect(container.textContent).toContain('CORRUPT');
    const back = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Back to autopsy',
    );
    expect(back).not.toBeNull();
    await act(async () => {
      back?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(wentBack).toBe(true);
  });

  it('falls back to a generic error when the handler is not registered', async () => {
    await render(
      <ViewerStage
        filename="mystery.bin"
        chosen={{ handlerId: 'ghost', formatId: 'ghost', confidence: 0.6, evidence: [] }}
        decoded={{ payload: {}, facts: {}, fidelity: 'full', losses: [] }}
        progress={1}
        error={null}
      />,
    );

    expect(container.textContent).toContain('UNSUPPORTED');
  });

  it('shows Embalm export buttons and a preservation report action when decoded', async () => {
    await render(
      <ViewerStage
        filename="vendors.slk"
        chosen={{ handlerId: 'spreadsheet', formatId: 'slk', confidence: 0.8, evidence: [] }}
        decoded={await decodedVendors()}
        progress={1}
        error={null}
        sha256="abc"
        sizeBytes={123}
      />,
    );

    expect(container.textContent).toContain('Embalm');
    expect(container.textContent).toContain('CSV');
    expect(container.textContent).toContain('Preservation report (JSON)');
  });

  it('offers a way back from a successful decode', async () => {
    let wentBack = false;
    await render(
      <ViewerStage
        filename="vendors.slk"
        chosen={{ handlerId: 'spreadsheet', formatId: 'slk', confidence: 0.8, evidence: [] }}
        decoded={await decodedVendors()}
        progress={1}
        error={null}
        onBack={() => { wentBack = true; }}
      />,
    );
    const back = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Exhume another');
    expect(back).not.toBeNull();
    await act(async () => { back?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(wentBack).toBe(true);
  });
});
