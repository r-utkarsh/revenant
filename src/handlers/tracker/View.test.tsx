/**
 * @file        src/handlers/tracker/View.test.tsx
 * @purpose     Tests for the tracker View: renders metadata and sample names.
 * @covers      src/handlers/tracker/View.tsx
 * @spec        handler-tracker spec (REQ-TR-4), blueprint §8.3
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { TrackerView } from './View.tsx';
import type { Decoded, FormatInfo } from '../../core/types.ts';
import type { TrackerModule } from './decode.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FORMAT: FormatInfo = {
  id: 'mod',
  name: 'ProTracker module',
  software: 'ProTracker',
  extensions: ['mod'],
};

const DECODED: Decoded<TrackerModule> = {
  payload: {
    title: 'Greetings From 1994',
    channels: 4,
    patternCount: 2,
    orderCount: 3,
    durationSeconds: 23.04,
    samples: [
      { name: 'HI THERE BBS WORLD', length: 512 },
      { name: 'CALL NODE 1 AT 14400', length: 512 },
    ],
    wav: new Uint8Array([82, 73, 70, 70]),
    orders: [0, 1, 0],
    // Pattern 1, row 0, channel 1: period 428 (C-2), sample 2, effect C40.
    patternData: (() => {
      const d = new Uint8Array(2 * 64 * 4 * 4);
      d.set([0x01, 0xac, 0x2c, 0x40], 64 * 4 * 4);
      return d;
    })(),
  },
  facts: {},
  fidelity: 'full',
  losses: [],
};

describe('TrackerView', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
    }
    container?.remove();
    root = null;
  });

  it('renders title, facts and sample names', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<TrackerView decoded={DECODED} format={FORMAT} />);
    });

    expect(container.textContent).toContain('Greetings From 1994');
    expect(container.textContent).toContain('HI THERE BBS WORLD');
    expect(container.textContent).toContain('CALL NODE 1 AT 14400');
    expect(container.textContent).toContain('4');
expect(container.querySelector('button')?.textContent).toContain('Play');
  });

  it('shows the static pattern for the chosen song position', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<TrackerView decoded={DECODED} format={FORMAT} />);
    });
    const grid = (): string => container.querySelector('[aria-label^="Pattern "]')?.textContent ?? '';
    expect(container.querySelector('[aria-label^="Pattern "]')?.getAttribute('aria-label')).toBe('Pattern 0, 64 rows by 4 channels');
    expect(grid()).not.toContain('C-2 02 C40');
    const position1 = container.querySelector('button[aria-label="Position 1, pattern 1"]') as HTMLButtonElement;
    await act(async () => {
      position1.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(position1.getAttribute('aria-pressed')).toBe('true');
    expect(grid()).toContain('C-2 02 C40');
    expect(container.querySelectorAll('[aria-label^="Pattern "] tbody tr')).toHaveLength(64);
    expect(container.textContent).toContain('Does not follow playback');
  });
});

