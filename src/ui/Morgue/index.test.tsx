/**
 * @file        src/ui/Morgue/index.test.tsx
 * @purpose     Tests for the Morgue drawer: metadata-only history list and Clear action.
 * @covers      src/ui/Morgue/index.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { Morgue, MorgueDrawer } from './index.tsx';
import type { MorgueEntry } from '../../core/morgue.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENTRY: MorgueEntry = {
  id: '11111111-1111-1111-1111-111111111111',
  name: 'bbs-art.ans',
  size: 1234,
  sha256: 'abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcde',
  formatId: 'ansi',
  timestamp: 1760000000000,
};

describe('Morgue', () => {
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

  it('renders the empty state when there are no entries', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<Morgue entries={[]} />);
    });

    expect(container.textContent).toContain('No dead files');
  });

  it('renders metadata-only entries and a Clear action', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<Morgue entries={[ENTRY]} now={ENTRY.timestamp + 120_000} />);
    });

    expect(container.textContent).toContain('bbs-art.ans');
    expect(container.textContent).toContain('ANSI · 1,234 B · abcdefab…');
    expect(container.textContent).toContain('2 min ago');
    expect(container.textContent).toContain('Clear');
  });
});

describe('MorgueDrawer', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
  });

  it('is a labelled modal dialog that takes focus, closes on Escape and clears on request', async () => {
    let closed = 0;
    let cleared = 0;
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(
        <MorgueDrawer open entries={[ENTRY]} onClose={() => (closed += 1)} onClear={() => (cleared += 1)} now={ENTRY.timestamp} />,
      );
    });
    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(dialog?.getAttribute('aria-label')).toBe('Morgue');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Close the Morgue');
    expect(dialog?.textContent).toContain('Just now');
    expect(dialog?.textContent).toContain('Never the file itself. Only the newest 50 are kept; older ones are deleted.');
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(closed).toBe(1);
    const clear = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Clear the Morgue');
    await act(async () => {
      clear?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(cleared).toBe(1);
  });

  it('renders nothing when closed and an empty state when there are no entries', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<MorgueDrawer open={false} entries={[ENTRY]} onClose={() => {}} onClear={() => {}} />);
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    act(() => root?.render(<MorgueDrawer open entries={[]} onClose={() => {}} onClear={() => {}} />));
    expect(container.textContent).toContain('No dead files exhumed yet.');
    const clear = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Clear the Morgue');
    expect(clear?.disabled).toBe(true);
  });
});
