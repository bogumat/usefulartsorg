import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createMachine } from '../tools/scaffolding/create-machine.mjs';
import { checkDefinition, checkInstance } from '../tools/validation/simulation.js';

test('the starter creates all three levels without overwriting another contributor', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vice-fixtures-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  await writeFile(join(dir,'package.json'), '{"type":"module"}');
  await symlink(resolve('engine'), join(dir,'engine'), 'junction');
  const root = join(dir, 'machines');
  await mkdir(root);
  for (const level of ['modelled', 'articulated', 'simulated']) {
    const id = 'vice-' + level;
    await createMachine(root, id, 'Example vice', level);
    const path = join(root, id);
    const entry = JSON.parse(await readFile(join(path,'manifest.json')));
    assert.equal(entry.level, level);
    assert.equal(entry.id, id);
    await assert.rejects(createMachine(root, id), {code:'EEXIST'});
    const file = join(path,'simulation/definition.js');
    if (level === 'modelled') {
      await assert.rejects(readFile(file), {code:'ENOENT'});
      continue;
    }
    const {default:spec} = await import(file);
    checkDefinition(id, spec);
    const vice = checkInstance(id, spec);
    vice.toggle();
    vice.advance(10);
    assert.equal(vice.gap, level === 'simulated' ? 24 : 0);
    const fixture = await import(join(path,'checks/browser.mjs'));
    assert.equal(typeof fixture.operation, 'function');
  }
  await assert.rejects(createMachine(root, '../vice'), /machine ID/);
  await assert.rejects(createMachine(root, 'vice', 'Vice', 'typo'), /level/);
});
