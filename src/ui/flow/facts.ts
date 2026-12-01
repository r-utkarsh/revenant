/**
 * @file        src/ui/flow/facts.ts
 * @purpose     Turns a handler's facts record into labelled rows for the viewer's Facts section:
 *              paired keys merge (width × height, cols × rows, stage size) and units are added.
 * @layer       ui/flow (pure; no DOM)
 * @invariants  Every fact appears exactly once, in the handler's order; unknown keys keep a readable
 *              label made from the key. Values are shown as text only.
 * @tests       src/ui/flow/facts.test.ts
 */

export interface FactRow {
  label: string;
  value: string;
}

const LABELS: Record<string, string> = {
  signature: 'Signature',
  version: 'Version',
  uncompressedLength: 'Declared length',
  frameCount: 'Frames',
  frameRate: 'Frame rate',
  bitsPerPixel: 'Depth',
  depth: 'Depth',
  planes: 'Planes',
  encoding: 'Encoding',
  origin: 'Origin',
  cells: 'Cells',
  characterSet: 'Character set',
  sauceTitle: 'SAUCE title',
  sauceAuthor: 'SAUCE author',
  sauceGroup: 'SAUCE group',
  fields: 'Fields',
  records: 'Records',
  codePage: 'Code page',
  title: 'Title',
  channels: 'Channels',
  patterns: 'Patterns',
  orders: 'Orders',
  durationSeconds: 'Duration',
  sampleCount: 'Samples',
};

const PAIRS: { keys: [string, string]; label: string; unit: string }[] = [
  { keys: ['width', 'height'], label: 'Dimensions', unit: '' },
  { keys: ['cols', 'rows'], label: 'Grid', unit: ' cells' },
  { keys: ['stageWidth', 'stageHeight'], label: 'Stage', unit: '' },
];

function labelFor(key: string): string {
  if (LABELS[key]) return LABELS[key];
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function valueFor(key: string, value: string | number): string {
  if (typeof value !== 'number') return value;
  if (key === 'frameRate') return `${Number(value.toFixed(2))} fps`;
  if (key === 'durationSeconds') return `${Number(value.toFixed(2))} s`;
  if (key === 'uncompressedLength') return `${value.toLocaleString('en-US')} bytes`;
  if (key === 'bitsPerPixel' || key === 'depth') return `${value} bpp`;
  return value.toLocaleString('en-US');
}

export function describeFacts(facts: Record<string, string | number>): FactRow[] {
  const keys = Object.keys(facts);
  const used = new Set<string>();
  const rows: FactRow[] = [];
  for (const key of keys) {
    if (used.has(key)) continue;
    const pair = PAIRS.find((p) => p.keys[0] === key && Object.hasOwn(facts, p.keys[1]));
    if (pair) {
      const [a, b] = pair.keys;
      used.add(a).add(b);
      rows.push({ label: pair.label, value: `${facts[a]} × ${facts[b]}${pair.unit}` });
      continue;
    }
    used.add(key);
    rows.push({ label: labelFor(key), value: valueFor(key, facts[key] as string | number) });
  }
  return rows;
}


const CREDIT_KEYS: [key: string, label: string][] = [
  ['sauceTitle', 'Title'],
  ['sauceAuthor', 'Author'],
  ['sauceGroup', 'Group'],
];

/** Credit rows for the toe tag (SAUCE title, author, group) in a fixed order; absent keys are skipped. */
export function creditRows(facts: Record<string, string | number>): FactRow[] {
  return CREDIT_KEYS.filter(([key]) => typeof facts[key] === 'string' && facts[key] !== '').map(([key, label]) => ({
    label,
    value: String(facts[key]),
  }));
}
