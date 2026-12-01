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
});
