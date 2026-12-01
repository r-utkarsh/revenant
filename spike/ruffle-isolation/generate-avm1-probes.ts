import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAvm1SecurityProbeFixtures } from '../../scripts/fixtures/writers/swf.ts';
import { buildSwfProbeFixtures } from '../../scripts/fixtures/writers/swf-probes.ts';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)));
const directory = resolve(root, 'fixtures', 'probes');
mkdirSync(directory, { recursive: true });
for (const fixture of [...buildAvm1SecurityProbeFixtures(), ...buildSwfProbeFixtures()]) {
  const path = resolve(directory, fixture.path.split('/').at(-1)!);
  if (existsSync(path)) {
    const existing = readFileSync(path);
    if (!existing.equals(Buffer.from(fixture.bytes))) {
      throw new Error(`Refusing to overwrite a differing probe fixture: ${path}`);
    }
    console.log(`Already current: ${path}.`);
  } else {
    writeFileSync(path, fixture.bytes, { flag: 'wx' });
    console.log(`Wrote ${path}.`);
  }
}
