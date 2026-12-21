// Check one package even if another contributor has an incomplete machine.
import { existsSync } from 'node:fs';
import { glob, readFile } from 'node:fs/promises';
import { run } from './run.mjs';
import { validId, validateEntry } from './validation/manifest.js';
import { contribution } from './validation/provenance.js';
import { checkModel } from './validation/models.js';
import { checkDefinition } from './validation/simulation.js';
import { checkInterfaces } from './validation/interfaces.js';

const id = process.argv[2];
if (!validId(id)) throw Error('Usage: npm run test:machine -- machine-id');
const root = 'machines/' + id;
const entry = JSON.parse(await readFile(root + '/manifest.json', 'utf8'));
validateEntry(id, entry);
const definition = root + '/simulation/definition.js';
if (existsSync(definition) !== existsSync(root + '/ui/controls.jsx')) {
  throw Error(id + ': provide both definition.js and controls.jsx');
}
const credits = root + '/sources.json';
contribution(id, entry.level, existsSync(definition),
  existsSync(credits) ? JSON.parse(await readFile(credits, 'utf8')) : null);
const spec = existsSync(definition) ? (await import('../' + definition)).default : undefined;
if (existsSync(definition)) {
  checkDefinition(id, spec);
  await checkInterfaces({ [id]: spec });
}
const poster = await readFile(root + '/assets/preview.webp');
if (poster.toString('ascii', 0, 4) !== 'RIFF' || poster.toString('ascii', 8, 12) !== 'WEBP') {
  throw Error(id + ': expected a WebP poster');
}
await checkModel(id + '.glb', await readFile(root + '/assets/model.glb'), spec?.asset === id ? spec : undefined);
if (spec && spec.asset !== id) {
  const variant = spec.asset.slice(id.length + 1);
  if (!spec.asset.startsWith(id + '-') || !validId(variant)) throw Error('Unexpected model variant');
  await checkModel(spec.asset + '.glb', await readFile(root + '/assets/' + variant + '.glb'), spec);
}
const files = await Array.fromAsync(glob(root + '/tests/**/*.test.{js,mjs}'));
if (files.length) await run(process.execPath, ['--test', ...files.sort()]);
else console.log(id + ' passed asset checks. No machine-specific tests supplied.');
