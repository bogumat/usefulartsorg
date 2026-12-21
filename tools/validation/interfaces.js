import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { checkInstance, checkUI } from './simulation.js';

// Load the actual JSX exports, including re-exports, once per build. The
// browser alone creates workers and applies styles. Keep this out of dist.
export async function checkInterfaces(definitions) {
  const ids = Object.keys(definitions);
  if (!ids.length) return;
  const outdir = 'node_modules/.cache/usefularts/controls';
  await build({
    entryPoints: ids.map(id => ({ in: 'machines/' + id + '/ui/controls.jsx', out: id })),
    bundle: true, splitting: true, platform: 'node', packages: 'external', jsx: 'automatic',
    format: 'esm', outdir, outExtension: { '.js': '.mjs' }, loader: { '.css': 'empty' },
    plugins: [{ name: 'worker-url', setup(builder) {
      builder.onLoad({ filter: /\.js$/ }, args => args.suffix === '?worker' ? { contents: 'export default ""' } : undefined);
    } }],
  });
  for (const id of ids) {
    const ui = await import(pathToFileURL(outdir + '/' + id + '.mjs'));
    checkUI(id, ui, checkInstance(id, definitions[id]));
  }
}
