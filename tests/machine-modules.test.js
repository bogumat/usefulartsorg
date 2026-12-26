import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { rigs } from '../tools/build/catalogue.js';
import { checkMachineImports, sharedModules } from '../tools/build/modules.js';

test('every operable machine and its local styles load on demand', async () => {
  const { metafile, outputFiles } = await build({
    entryPoints: ['website/workshop/app.jsx'],
    bundle: true, splitting: true, write: false, format: 'esm', jsx: 'automatic',
    outdir: 'dist/assets', metafile: true,
    plugins: [sharedModules({ entries: '../machines/catalogue.js', vendor: '../vendor/three.js' })],
  });
  checkMachineImports(metafile);
  const loaders = metafile.inputs['machines:registry'].imports;
  assert.deepEqual(loaders.map(i => i.path), rigs.map(id => 'rig:' + id));
  assert.ok(loaders.every(i => i.kind === 'dynamic-import'));
  for (const id of rigs) {
    const [path] = Object.entries(metafile.outputs).find(([, file]) => file.entryPoint === 'rig:' + id) ?? [];
    assert.ok(path, 'missing lazy module for ' + id);
    const styles = 'machines/' + id + '/ui/styles.css';
    if (existsSync(styles) && readFileSync(styles, 'utf8').replace(/\/\*[^]*?\*\//g, '').trim()) {
      const file = outputFiles.find(f => basename(f.path) === basename(path));
      assert.ok(file.text.includes(':where([data-machine='), id + ' styles must stay local');
    }
  }
});

test('the workshop and other machines may not import machine internals', () => {
  const check = (file, path) => checkMachineImports({ inputs: { [file]: { imports: [{ path }] } } });
  assert.throws(() => check('website/workshop/app.jsx', 'machines/a/ui/controls.jsx'), /outside its machine/);
  assert.throws(() => check('machines/a/ui/controls.jsx', 'machines/b/simulation/model.js'), /outside its machine/);
  assert.throws(() => check('machines/a/ui/controls.jsx', 'archives:machines/b/hardware/kit.zip'), /outside its machine/);
  assert.throws(() => check('machines/a/ui/controls.jsx', 'machines/a/ui/styles.css'), /without importing/);
  check('machines/a/ui/controls.jsx', 'engine/ui/control-section.jsx');
});
