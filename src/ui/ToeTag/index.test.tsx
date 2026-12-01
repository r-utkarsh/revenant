/**
 * @file        src/ui/ToeTag/index.test.tsx
 * @purpose     Tests for the toe tag: fact rows, exhibit number, status stamp, and the mini tag.
 * @covers      src/ui/ToeTag/index.tsx
 * @spec        DESIGN.md (Toe tag)
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { MiniTag, ToeTag } from './index.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ToeTag', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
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

  it('shows the filename, every fact row, the exhibit number and the DECEASED stamp', async () => {
    await render(
      <ToeTag
        filename="hello-fws.swf"
        exhibit={4}
        rows={[
          { label: 'Size', value: '97 bytes' },
          { label: 'Detected', value: 'Flash movie' },
        ]}
      />,
    );
    expect(container.textContent).toContain('hello-fws.swf');
    expect(container.textContent).toContain('Exhibit 004');
    expect(container.textContent).toContain('97 bytes');
    expect(container.textContent).toContain('Flash movie');
    const stamp = container.querySelector('[role="status"]');
    expect(stamp?.textContent).toBe('Deceased');
  });

  it('stamps UNKNOWN and REVENANT when asked', async () => {
    await render(<ToeTag filename="x.bin" status="UNKNOWN" />);
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Unknown');
    act(() => root?.render(<MiniTag filename="x.bin" sizeBytes={2048} sha256={'a'.repeat(64)} />));
    expect(container.textContent).toContain('2,048 bytes · aaaaaaaa…');
    expect(container.querySelector('.stamp')?.textContent).toBe('Revenant');
    // The viewer's stamp never changes, so it is not announced as a live status.
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it('shows SAUCE credits on the mini tag as plain text (an HTML payload creates no elements)', async () => {
    await render(
      <MiniTag
        filename="x.ans"
        credits={[
          { label: 'Title', value: '<img src=x onerror=alert(1)>' },
          { label: 'Author', value: 'Ada' },
        ]}
      />,
    );
    const dl = container.querySelector('dl[aria-label="Credits in the file"]');
    expect(dl?.textContent).toBe('Title<img src=x onerror=alert(1)>AuthorAda');
    expect(container.querySelector('img')).toBeNull();
    act(() => root?.render(<MiniTag filename="x.bin" />));
    expect(container.querySelector('dl')).toBeNull();
  });
});
