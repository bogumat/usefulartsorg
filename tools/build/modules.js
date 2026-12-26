import { build, transform } from 'esbuild';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { zipSync } from 'three/addons/libs/fflate.module.js';
import { rigs } from './catalogue.js';

// A literal import per rig lets esbuild split shared dependencies without
// importing the rest of the fleet when a visitor opens one workshop.
function registry() {
  const loaders = rigs.map(id => `['${id}', () => import('rig:${id}')]`);
  return 'export const workshops = new Map([' + loaders.join(',\n') + ']);';
}

async function rigModule(id) {
  const dir = './machines/' + id;
  const file = dir + '/ui/styles.css';
  let styles = '';
  if (existsSync(file)) {
    // :where adds no specificity, so shared controls keep their cascade.
    const source = await readFile(file, 'utf8');
    const { code } = await transform(`:where([data-machine="${id}"]) {\n${source}\n}`, {
      loader: 'css', sourcefile: file, minify: true, supported: { nesting: false },
    });
    styles = code;
  }
  return `export { default as spec } from '${dir}/simulation/definition.js';
          export * from '${dir}/ui/controls.jsx';
          export const styles = ${JSON.stringify(styles)};`;
}

// Keep the boundary enforceable even when new features are added later.
// Shared behaviour belongs in the engine, never in a sibling machine.
export function checkMachineImports({ inputs }) {
  const owner = file => file.startsWith('rig:') ? file.slice(4) : /^(?:workers:|archives:)?machines\/([^/]+)\//.exec(file)?.[1];
  for (const [file, { imports }] of Object.entries(inputs)) {
    for (const { path, kind, external } of imports) {
      if (external || !owner(path)) continue;
      if (file === 'machines:registry' && path.startsWith('rig:') && kind === 'dynamic-import') continue;
      if (owner(file) !== owner(path)) throw Error(file + ': cannot import ' + path + ' outside its machine');
      if (path.endsWith('.css')) throw Error(file + ': place styles in ui/styles.css without importing them');
    }
  }
}

export function sharedModules({ vendor, entries }) {
  return { name: 'shared-modules', setup(builder) {
    const three = resolve('engine/rendering/three.js');
    builder.onResolve({ filter: /\/three\.js$/ }, args => {
      if (resolve(args.resolveDir, args.path) === three) return { path: vendor, external: true };
    });
    builder.onResolve({ filter: /^machine-catalogue$/ }, () => ({ path: entries, external: true }));
    builder.onResolve({ filter: /^machine-registry$/ }, () => ({ path: 'registry', namespace: 'machines' }));
    builder.onLoad({ filter: /.*/, namespace: 'machines' }, () => ({
      contents: registry(), resolveDir: process.cwd(),
    }));
    builder.onResolve({ filter: /^rig:/, namespace: 'machines' }, args => ({
      path: args.path.slice(4), namespace: 'rig',
    }));
    builder.onLoad({ filter: /.*/, namespace: 'rig' }, async ({ path }) => ({
      contents: await rigModule(path), resolveDir: process.cwd(),
    }));
    builder.onResolve({ filter: /\/archive\.json\?zip$/ }, args => ({
      path: relative(process.cwd(), resolve(args.resolveDir, dirname(args.path))).split(sep).join('/') + '.zip',
      namespace: 'archives',
    }));
    builder.onLoad({ filter: /\.zip$/, namespace: 'archives' }, async ({ path }) => {
      // Publish only named files. Editor backups and local settings stay local.
      const dir = path.slice(0, -4);
      const names = JSON.parse(await readFile(dir + '/archive.json', 'utf8'));
      const files = {};
      for (const name of names) {
        if (!/^[\w-]+\.[\w-]+$/.test(name)) throw Error('Invalid archive filename ' + name);
        files[basename(dir) + '/' + name] = await readFile(dir + '/' + name);
      }
      // ZIP timestamps would otherwise invalidate the URL on every build.
      return { contents: zipSync(files, { mtime: new Date(1980, 0, 1) }), loader: 'file' };
    });
    builder.onResolve({ filter: /\.js\?worker$/ }, args => ({
      path: relative(process.cwd(), resolve(args.resolveDir, args.path.split('?')[0])).split(sep).join('/'),
      namespace: 'workers',
    }));
    builder.onLoad({ filter: /.*/, namespace: 'workers' }, async ({ path }) => {
      // The file loader fingerprints the compiled worker, so unrelated rigs
      // can both use e.g. "import-worker.js" without one replacing the other.
      const { outputFiles } = await build({
        entryPoints: [path], bundle: true, format: 'esm', minify: true, write: false,
      });
      return { contents: outputFiles[0].contents, loader: 'file' };
    });
  } };
}
