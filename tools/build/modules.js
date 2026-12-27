import { build, transform } from 'esbuild';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, relative, resolve, sep } from 'node:path';
import { machines, rigs } from './catalogue.js';
import { definitions } from './definitions.js';

export const browserEntries = {
  field: 'website/components/field.jsx',
  workshop: 'website/workshop/app.jsx',
  gallery: 'website/gallery/gallery.js',
  music: 'website/music.js',
};

// A literal import per rig lets esbuild split shared dependencies without
// importing the rest of the fleet when a visitor opens one workshop.
function registry() {
  const loaders = rigs.map(id => `['${id}', () => import('rig:${id}')]`);
  return 'export const workshops = new Map([' + loaders.join(',\n') + ']);';
}

// Include bundled workers, but leave optional dynamic imports (e.g. upload
// parsers) on demand. Paths refer to the final fingerprinted build outputs.
export function workshopFiles(outputs, shell) {
  function scripts(entry) {
    const files = new Set([entry]);
    for (const file of files) {
      for (const { path, kind, external } of outputs[file].imports) {
        if (!external && path.endsWith('.js') && (kind === 'import-statement' || kind === 'file-loader')) {
          files.add(path);
        }
      }
    }
    return files;
  }
  const shared = scripts(shell);
  const entries = new Map(Object.entries(outputs).map(([path, file]) => [file.entryPoint, path]));
  return machines.map(({ id }) => {
    const entry = entries.get('rig:' + id);
    const files = entry ? [...scripts(entry)].filter(file => !shared.has(file)) : [];
    return { id, model: definitions[id]?.asset ?? id, scripts: files.map(file => './assets/' + basename(file)) };
  });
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
  // The generic cutting simulation and blank editor belong to process rigs.
  // A custom Model provides its own snapshot and restore methods.
  const custom = !!definitions[id].Model;
  return `export { default as spec } from '${dir}/simulation/definition.js';
          export * from '${dir}/ui/controls.jsx';
          export { saveSession, restoreSession } from './website/workshop/${custom ? 'model-session' : 'session'}.js';
          ${custom ? '' : "export { BlankForm } from './website/workshop/cutting.jsx';"}
          export const styles = ${JSON.stringify(styles)};`;
}

// Keep the boundary enforceable even when new features are added later.
// Shared behaviour belongs in the engine, never in a sibling machine.
export function checkMachineImports({ inputs }) {
  const owner = file => file.startsWith('rig:') ? file.slice(4) : /^(?:workers:)?machines\/([^/]+)\//.exec(file)?.[1];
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
