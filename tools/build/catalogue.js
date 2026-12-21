// Only Node reads the source tree. Browsers get the small generated catalogue.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { contribution } from '../validation/provenance.js';
import { validId, validateEntry } from '../validation/manifest.js';

const root = fileURLToPath(new URL('../../machines/', import.meta.url));
export const machines = [];
export const rigs = [];
export const assets = new Map();
function asset(file, path) {
  if (assets.has(file)) throw Error('Duplicate published asset ' + file);
  if (!existsSync(path)) throw Error('Missing ' + path);
  assets.set(file, path);
}
for (const dir of readdirSync(root, { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name))) {
  const id = dir.name;
  if (!dir.isDirectory() || id.startsWith('_') || id.startsWith('.')) continue;
  const base = root + id + '/';
  const entry = JSON.parse(readFileSync(base + 'manifest.json', 'utf8'));
  validateEntry(id, entry);
  asset(id + '.glb', base + 'assets/model.glb');
  asset(id + '.webp', base + 'assets/preview.webp');
  for (const file of readdirSync(base + 'assets')) {
    if (file !== 'model.glb' && file.endsWith('.glb')) {
      if (!validId(file.slice(0,-4))) throw Error('Invalid model variant ' + file);
      asset(id + '-' + file, base + 'assets/' + file);
    }
  }
  if (existsSync(base + 'examples')) {
    for (const file of readdirSync(base + 'examples')) {
      if (/^[\w-]+\.(zip|nc|gc|gcode|svg|dxf)$/.test(file)) asset(file, base + 'examples/' + file);
    }
  }
  const definition = existsSync(base + 'simulation/definition.js');
  if (definition !== existsSync(base + 'ui/controls.jsx')) throw Error(id + ': provide both definition.js and controls.jsx');
  const source = base + 'sources.json';
  const credits = existsSync(source) ? JSON.parse(readFileSync(source, 'utf8')) : null;
  machines.push({ ...entry, ...contribution(id, entry.level, definition, credits) });
  if (definition) rigs.push(id);
}
machines.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.id.localeCompare(b.id));
export const modelPath = id => assets.get(id + '.glb');
