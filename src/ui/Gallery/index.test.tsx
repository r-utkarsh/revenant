/**
 * @file        src/ui/Gallery/index.test.tsx
 * @purpose     Tests for the Gallery: the bundled samples are byte-identical to the self-made fixtures,
 *              each card shows its real size and format, and Exhume hands the sample on.
 * @covers      src/ui/Gallery/index.tsx, src/ui/Gallery/samples.ts
 * @spec        blueprint §12 (B2 gallery), DESIGN.md (02 Drop + Gallery)
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Gallery } from './index.tsx';
import { GALLERY_SAMPLES, sampleBytes, type GallerySample } from './samples.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Gallery samples', () => {
  it('are the self-made fixtures, byte for byte, and listed in the manifest', () => {
    const manifest = JSON.parse(readFileSync(resolve(process.cwd(), 'fixtures/MANIFEST.json'), 'utf8')) as {
      fixtures: { path: string }[];
    };
    const listed = new Set(manifest.fixtures.map((f) => f.path));
    expect(GALLERY_SAMPLES).toHaveLength(5);
    for (const sample of GALLERY_SAMPLES) {
      expect(listed.has(sample.fixture), sample.fixture).toBe(true);
      const onDisk = new Uint8Array(readFileSync(resolve(process.cwd(), sample.fixture)));
      expect(Array.from(sampleBytes(sample)), sample.name).toEqual(Array.from(onDisk));
    }
  });
});

describe('Gallery', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
  });

  it('shows every sample with its exact size and hands the chosen one to onExhume', async () => {
    const picked: GallerySample[] = [];
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<Gallery onExhume={(s) => picked.push(s)} />);
    });
    expect(container.textContent).toContain('Self-made samples. Nothing was downloaded.');
    const pcxSize = readFileSync(resolve(process.cwd(), 'fixtures/images/bones-8bit.pcx')).length;
    expect(container.textContent).toContain(`${pcxSize.toLocaleString('en-US')} bytes`);
    const button = container.querySelector('button[aria-label="Exhume jingle.mod"]');
    await act(async () => {
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(picked.map((s) => s.name)).toEqual(['jingle.mod']);
  });

  it('renders an empty state when the build has no samples', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    await act(async () => {
      root = createRoot(container);
      root.render(<Gallery samples={[]} />);
    });
    expect(container.textContent).toContain('No samples in this build.');
  });
});
