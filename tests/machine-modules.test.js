import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { rigs } from '../tools/build/catalogue.js';
import { definitions } from '../tools/build/definitions.js';
import { browserEntries, checkMachineImports, sharedModules, workshopFiles } from '../tools/build/modules.js';

// Follow the static chunk graph that the browser downloads on import.
function dependencies(outputs, entry) {
  const chunks = new Set([entry]);
  const inputs = new Set();
  for (const path of chunks) {
    const chunk = outputs[path];
    for (const input of Object.keys(chunk.inputs)) inputs.add(input);
    for (const { path, kind, external } of chunk.imports) {
      if (!external && kind === 'import-statement') chunks.add(path);
    }
  }
  return inputs;
}

test('every operable machine and its local styles load on demand', async () => {
  const { metafile, outputFiles } = await build({
    entryPoints: browserEntries,
    bundle: true, splitting: true, write: false, format: 'esm', jsx: 'automatic',
    outdir: 'dist/assets', metafile: true,
    plugins: [sharedModules({ entries: '../machines/catalogue.js', vendor: '../vendor/three.js' })],
  });
  checkMachineImports(metafile);
  for (const name of ['field', 'gallery', 'music']) {
    const inputs = dependencies(metafile.outputs, 'dist/assets/' + name + '.js');
    for (const input of inputs) {
      assert.doesNotMatch(input, /^node_modules\/react(-dom)?\//, name + ' should load without React');
    }
  }
  const loaders = metafile.inputs['machines:registry'].imports;
  assert.deepEqual(loaders.map(i => i.path).sort(), rigs.map(id => 'rig:' + id).sort());
  assert.ok(loaders.every(i => i.kind === 'dynamic-import'));
  const cutting = ['engine/mechanics/machine.js', 'website/workshop/cutting.jsx'];
  const shared = dependencies(metafile.outputs, 'dist/assets/workshop.js');
  const prefetch = workshopFiles(metafile.outputs, 'dist/assets/workshop.js');
  for (const file of cutting) assert.ok(!shared.has(file), 'workshop shell loads ' + file);
  for (const id of rigs) {
    const [path] = Object.entries(metafile.outputs).find(([, file]) => file.entryPoint === 'rig:' + id) ?? [];
    assert.ok(path, 'missing lazy module for ' + id);
    const group = prefetch.find(machine => machine.id === id);
    assert.equal(group.model, definitions[id].asset);
    assert.equal(group.scripts[0], './assets/' + basename(path));
    // Check what the build injects. A machine can still opt into shared helpers.
    const injected = metafile.inputs['rig:' + id].imports.map(i => i.path);
    const custom = !!definitions[id].Model;
    assert.ok(injected.includes('website/workshop/' + (custom ? 'model-session' : 'session') + '.js'));
    assert.equal(injected.includes('website/workshop/cutting.jsx'), !custom, id + ' blank editor');
    const styles = 'machines/' + id + '/ui/styles.css';
    if (existsSync(styles) && readFileSync(styles, 'utf8').replace(/\/\*[^]*?\*\//g, '').trim()) {
      const file = outputFiles.find(f => basename(f.path) === basename(path));
      assert.ok(file.text.includes(':where([data-machine='), id + ' styles must stay local');
    }
  }
});

test('workshop prefetch includes static dependencies and workers, leaving optional imports on demand', () => {
  const id = rigs[0];
  const common = { kind: 'import-statement', path: 'common.js' };
  const outputs = {
    'shell.js': { imports: [common] },
    'common.js': { imports: [] },
    'machine.js': { entryPoint: 'rig:' + id, imports: [
      common, { kind: 'import-statement', path: 'part.js' },
      { kind: 'dynamic-import', path: 'optional.js' },
      { kind: 'import-statement', path: 'vendor.js', external: true },
    ] },
    'part.js': { imports: [common, { kind: 'file-loader', path: 'worker.js' }] },
    'worker.js': { imports: [] },
  };
  const group = workshopFiles(outputs, 'shell.js').find(machine => machine.id === id);
  assert.deepEqual(group.scripts, ['./assets/machine.js', './assets/part.js', './assets/worker.js']);
});

test('the workshop and other machines may not import machine internals', () => {
  const check = (file, path) => checkMachineImports({ inputs: { [file]: { imports: [{ path }] } } });
  assert.throws(() => check('website/workshop/app.jsx', 'machines/a/ui/controls.jsx'), /outside its machine/);
  assert.throws(() => check('machines/a/ui/controls.jsx', 'machines/b/simulation/model.js'), /outside its machine/);
  assert.throws(() => check('machines/a/ui/controls.jsx', 'machines/a/ui/styles.css'), /without importing/);
  check('machines/a/ui/controls.jsx', 'engine/ui/control-section.jsx');
});
