/**
 * @file        src/ui/flow/facts.test.ts
 * @purpose     Tests for fact labelling: pairs merge, units are added, every fact appears once.
 * @covers      src/ui/flow/facts.ts
 */

import { describe, it, expect } from 'vitest';
import { creditRows, describeFacts } from './facts.ts';

describe('describeFacts', () => {
  it('merges paired facts and adds units, in the handler order', () => {
    expect(
      describeFacts({
        signature: 'FWS',
        version: 6,
        uncompressedLength: 97,
        stageWidth: 550,
        stageHeight: 400,
        frameCount: 2,
        frameRate: 24,
      }),
    ).toEqual([
      { label: 'Signature', value: 'FWS' },
      { label: 'Version', value: '6' },
      { label: 'Declared length', value: '97 bytes' },
      { label: 'Stage', value: '550 × 400' },
      { label: 'Frames', value: '2' },
      { label: 'Frame rate', value: '24 fps' },
    ]);
    expect(describeFacts({ cols: 80, rows: 24 })).toEqual([{ label: 'Grid', value: '80 × 24 cells' }]);
    expect(describeFacts({ width: 64, height: 48, bitsPerPixel: 8 })).toEqual([
      { label: 'Dimensions', value: '64 × 48' },
      { label: 'Depth', value: '8 bpp' },
    ]);
  });

  it('keeps an unpaired half and labels unknown keys readably', () => {
    expect(describeFacts({ width: 3, someNewFact: 'x', durationSeconds: 7.68 })).toEqual([
      { label: 'Width', value: '3' },
      { label: 'Some new fact', value: 'x' },
      { label: 'Duration', value: '7.68 s' },
    ]);
  });
});

describe('creditRows', () => {
  it('lists SAUCE title, author and group in that order and skips missing ones', () => {
    expect(creditRows({ sauceGroup: 'iCE', cols: 80, sauceTitle: 'Crypt' })).toEqual([
      { label: 'Title', value: 'Crypt' },
      { label: 'Group', value: 'iCE' },
    ]);
    expect(creditRows({ width: 4 })).toEqual([]);
  });
});