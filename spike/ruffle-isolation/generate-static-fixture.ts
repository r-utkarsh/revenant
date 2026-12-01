import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildStaticVisualSwfFixture } from '../../scripts/fixtures/writers/swf.ts';

const directory = resolve(fileURLToPath(new URL('.', import.meta.url)), 'fixtures');
mkdirSync(directory, { recursive: true });
writeFileSync(resolve(directory, 'static-shape.swf'), buildStaticVisualSwfFixture());
console.log('Wrote harness-only static-shape.swf.');
