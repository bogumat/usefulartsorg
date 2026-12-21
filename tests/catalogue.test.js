import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { assets, machines, rigs } from '../tools/build/catalogue.js';
import { validateEntry, validId } from '../tools/validation/manifest.js';
import { checkModel } from '../tools/validation/models.js';

test('machine directories are safe identifiers and metadata matches the path', () => {
  for (const id of ['', '..', undefined, 'a/b', '../mill', 'my machine', 'Mill', 'mill--a', '_template']) {
    assert.equal(validId(id), false);
  }
  const entry = { id: 'mill-1', model: 'Mill 1', kind: 'mill' };
  validateEntry('mill-1', entry);
  assert.throws(() => validateEntry('mill-2', entry), /mismatched/);
  assert.throws(() => validateEntry('mill-1', { ...entry, azimuth: 'east' }), /azimuth/);
  assert.throws(() => validateEntry('mill-1', { ...entry, kind: ' ' }), /kind/);
});

test('the four original workshop links, variants and printable samples stay available', () => {
  const original = ['sherline-5400', 'unimat-3', 'bambu-p1p', 'xtool-d1'];
  assert.deepEqual(machines.map(m => m.id).filter(id => original.includes(id)), original);
  for (const id of original) assert.ok(rigs.includes(id));
  for (const name of ['unimat-3-cabinet.glb', 'spiral-vase.zip', 'mini-rocket.zip']) assert.ok(assets.has(name));
  assert.ok(!machines.some(machine => machine.id === '_template'));
});

test('starter geometry is a standalone model with renderable bounds', async () => {
  const bytes = await readFile(new URL('../machines/_template/assets/model.glb', import.meta.url));
  const fit = await checkModel('starter', bytes);
  assert.ok(fit.diameter > 0 && fit.size.y > 0);
  await assert.rejects(checkModel('malformed', Buffer.from('bad')), /binary glTF/);
});
