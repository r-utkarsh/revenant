/**
 * @file        src/ui/Autopsy/index.test.tsx
 * @purpose     Tests for the Autopsy modes: confident (pre-selected, real confidence, era, evidence),
 *              pick (nothing selected, no stand-in "unknown 0%", Resurrect waits for a choice, any
 *              format can be chosen by hand) and unidentified (plain explanation, empty-file wording).
 * @covers      src/ui/Autopsy/index.tsx
 * @spec        blueprint §7, DESIGN.md (04, 05)
 */

import { describe, it, expect, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { Autopsy, autopsyMode, type AutopsyCandidate } from './index.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SHA = '5df213b5d246c5840bf609b1de96e27902a7134080052e0a079bc32a03ee5a8e';
const SWF: AutopsyCandidate = {
  handlerId: 'flash',
  formatId: 'swf',
  confidence: 0.9,
  evidence: ['SWF signature FWS, version 6', 'Extension .swf agrees'],
  formatName: 'Flash movie',
  era: [1996, 2020],
  endOfLife: 'Adobe Flash Player end-of-life on 2020-12-31',
};
const DBF: AutopsyCandidate = { handlerId: 'spreadsheet', formatId: 'dbf', confidence: 0.8, evidence: ['dBASE III version byte 0x03 at offset 0'], formatName: 'dBASE III database' };
const FORMATS = [
  { handlerId: 'flash', formatId: 'swf', name: 'Flash movie' },
  { handlerId: 'spreadsheet', formatId: 'dbf', name: 'dBASE III database' },
  { handlerId: 'spreadsheet', formatId: 'slk', name: 'SYLK spreadsheet' },
];

describe('autopsyMode', () => {
  it('picks the mode from the candidates and the auto-selection', () => {
    expect(autopsyMode(0, false, false)).toBe('unidentified');
    expect(autopsyMode(1, true, false)).toBe('confident');
    expect(autopsyMode(1, true, true)).toBe('pick');
    expect(autopsyMode(2, false, false)).toBe('pick');
  });
});

describe('Autopsy', () => {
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
  const button = (text: string): HTMLButtonElement | undefined =>
    Array.from(container.querySelectorAll('button')).find((b) => b.textContent === text);
  const click = async (el: Element | null | undefined): Promise<void> => {
    await act(async () => {
      el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  };

  it('confident: shows the tag facts, the pre-selected candidate with its own score, era and evidence', async () => {
    let resurrected = 0;
    await render(
      <Autopsy
        filename="hello-fws.swf"
        sizeBytes={97}
        sha256={SHA}
        exhibit={1}
        candidates={[SWF]}
        autoSelected
        selected={SWF}
        formats={FORMATS}
        onResurrect={() => (resurrected += 1)}
      />,
    );
    expect(container.textContent).toContain('Carbon-dating complete.');
    expect(container.textContent).toContain('97 bytes');
    expect(container.textContent).toContain('5df213b5…ee5a8e');
    expect(container.textContent).toContain('Flash movie (SWF)');
    expect(container.querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('90');
    expect(container.textContent).toContain('1996 – 2020');
    expect(container.textContent).toContain('Adobe Flash Player end-of-life on 2020-12-31.');
    expect(container.textContent).toContain('SWF signature FWS, version 6');
    await click(button('Resurrect'));
    expect(resurrected).toBe(1);
  });

  it('pick: nothing is pre-selected and the tag never claims "unknown" or 0%', async () => {
    await render(<Autopsy filename="vendors.dbf" sizeBytes={516} sha256={SHA} candidates={[DBF]} formats={FORMATS} />);
    expect(container.textContent).toContain('Which dead format is it?');
    expect(container.textContent).not.toMatch(/(^|[^0-9])0%/);
    expect(container.textContent).not.toMatch(/\bunknown\b/i);
    expect(container.textContent).toContain('80%');
    const resurrect = button('Resurrect');
    expect(resurrect?.disabled).toBe(true);
    expect(container.textContent).toContain('Pick a format above to resurrect the file.');
  });

  it('pick: choosing a candidate reports it; the button names the format', async () => {
    const picked: AutopsyCandidate[] = [];
    await render(
      <Autopsy filename="vendors.dbf" candidates={[DBF]} formats={FORMATS} onSelect={(c) => picked.push(c)} />,
    );
    await click(container.querySelector('input[type="radio"]'));
    expect(picked.map((c) => c.formatId)).toEqual(['dbf']);
    act(() =>
      root?.render(<Autopsy filename="vendors.dbf" candidates={[DBF]} formats={FORMATS} selected={DBF} onSelect={(c) => picked.push(c)} />),
    );
    expect(button('Resurrect as DBF')?.disabled).toBe(false);
    expect(container.textContent).toContain('80%');
  });

  it('pick: any registered format can be chosen by hand', async () => {
    const picked: AutopsyCandidate[] = [];
    await render(<Autopsy filename="x.dbf" candidates={[DBF]} formats={FORMATS} onSelect={(c) => picked.push(c)} />);
    const select = container.querySelector('select') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['Not one of these', 'Flash movie', 'SYLK spreadsheet']);
    await act(async () => {
      select.value = 'spreadsheet:slk';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(picked[0]).toMatchObject({ handlerId: 'spreadsheet', formatId: 'slk', confidence: 0 });
  });

  it('confident: "Choose another format" switches to the pick list', async () => {
    await render(<Autopsy filename="hello-fws.swf" candidates={[SWF]} autoSelected selected={SWF} formats={FORMATS} />);
    await click(button('Choose another format'));
    expect(container.textContent).toContain('Which dead format is it?');
  });

  it('unidentified: explains why, stamps UNKNOWN and offers only Exhume another', async () => {
    let exhumed = 0;
    await render(<Autopsy filename="random-noise.bin" sizeBytes={4096} sha256={SHA} onExhumeAnother={() => (exhumed += 1)} />);
    expect(container.textContent).toContain('Nothing here is confident enough to name.');
    expect(container.textContent).toContain('No handler scored 50% or higher.');
    expect(container.textContent).toContain('No handler reads the .bin extension');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Unknown');
    expect(button('Resurrect')).toBeUndefined();
    await click(button('Exhume another'));
    expect(exhumed).toBe(1);
  });

  it('unidentified: an empty file says it is empty', async () => {
    await render(<Autopsy filename="empty.bin" sizeBytes={0} sha256={SHA} />);
    expect(container.textContent).toContain('This file is empty. Zero bytes leave nothing to identify.');
    expect(container.textContent).toContain('The file is 0 bytes long');
  });
});
