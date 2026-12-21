import { build } from 'esbuild';
import { basename, resolve } from 'node:path';
import { rigs } from './catalogue.js';

// Keep the gallery independent of the simulation and UI code. Each rig's
// controls, optional hardware panel and binding function travel together.
function registry() {
  const imports = rigs.map((id, i) =>
    `import spec${i} from './machines/${id}/simulation/definition.js';
     import * as ui${i} from './machines/${id}/ui/controls.jsx';`);
  const entries = rigs.map((id, i) =>
    `'${id}': { ...ui${i}, spec: spec${i} }`);
  return imports.join('\n') + '\nexport const workshops = {' + entries.join(',\n') + '};';
}

export function sharedModules({ vendor, physics, entries, hash }) {
  return { name: 'shared-modules', setup(builder) {
    const three = resolve('engine/rendering/three.js');
    builder.onResolve({ filter: /\/three\.js$/ }, args => {
      if (resolve(args.resolveDir, args.path) === three) return { path: vendor, external: true };
    });
    builder.onResolve({ filter: /^@dimforge\/rapier3d-compat$/ }, () => ({ path: physics, external: true }));
    builder.onResolve({ filter: /^machine-catalogue$/ }, () => ({ path: entries, external: true }));
    builder.onResolve({ filter: /^machine-registry$/ }, () => ({ path: 'registry', namespace: 'machines' }));
    builder.onLoad({ filter: /.*/, namespace: 'machines' }, () => ({
      contents: registry(), resolveDir: process.cwd(),
    }));
    builder.onResolve({ filter: /\.js\?worker$/ }, args => ({
      path: resolve(args.resolveDir, args.path.split('?')[0]), namespace: 'workers',
    }));
    const workers = new Set();
    builder.onLoad({ filter: /.*/, namespace: 'workers' }, async ({ path }) => {
      const file = 'assets/' + basename(path);
      if (workers.has(file)) throw Error('Duplicate worker: ' + file);
      workers.add(file);
      await build({ entryPoints: [path], bundle: true, format: 'esm', minify: true, outfile: 'dist/' + file });
      return { contents: 'export default ' + JSON.stringify('./' + file + '?v=' + await hash(file)) };
    });
  } };
}
