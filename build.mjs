// Pre-render both entry points. Each view loads its own modules on first use.
import { build, transform } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { machines } from './machines/catalogue.js';
import { GLTFLoader, MeshoptDecoder } from './src/three.js';
import { preparePreview, previewFit } from './src/preview.js';

const output = 'node_modules/.cache/usefularts';
await build({
  entryPoints: ['src/site.jsx'], bundle: true, packages: 'external',
  platform: 'node', format: 'esm', jsx: 'automatic', outdir: output,
  outExtension: { '.js': '.mjs' },
});
const { Page } = await import('./' + output + '/site.mjs');
const html = renderToStaticMarkup(createElement(Page));
const faces = [
  ['share-tech-mono', 'latin-400'], ['league-gothic', 'latin-400'],
  ['newsreader', 'latin-700'], ['barlow-condensed', 'latin-700'], ['shippori-mincho-b1', '800'],
];
const glyphs = [...new Set(html.match(/\p{Script=Han}/gu))].map(c => c.codePointAt(0));
await mkdir('assets/fonts', { recursive: true });
let fonts = '';
for (const [family, variant] of faces) {
  const dir = 'node_modules/@fontsource/' + family;
  await copyFile(dir + '/LICENSE', 'assets/fonts/' + family + '-LICENSE.txt');
  const css = await readFile(dir + '/' + variant + '.css', 'utf8');
  for (const face of css.match(/@font-face\s*{[^}]*}/g)) {
    const ranges = [...face.matchAll(/U\+([0-9a-f]+)(?:-([0-9a-f]+))?/gi)];
    const used = glyphs.filter(x => ranges.some(([,a,b=a]) => x >= parseInt(a,16) && x <= parseInt(b,16)));
    if (ranges.length && !used.length) continue;
    const file = face.match(/files\/([^)]*?\.woff2)/)[1];
    await copyFile(dir + '/files/' + file, 'assets/fonts/' + file);
    fonts += face.replace(/src:[^;]+;/, "src:url(./fonts/" + file + ") format('woff2');")
      .replace(/unicode-range:[^;]+;/,'unicode-range:' + used.map(n=>'U+'+n.toString(16)).join(',') + ';');
  }
}
// Both pages share a single local Three.js build. Keep the machine catalogue
// external so editing a gallery entry never needs a rebuild.
const digest = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 10);
const hash = async path => digest(await readFile(path));
await build({
  entryPoints: ['src/three.js'], bundle: true, format: 'esm', minify: true,
  outfile: 'vendor/three.js', banner: { js: '/*! Three.js r180 and Meshoptimizer. See LICENSE.txt. */' },
});
const vendor = '../vendor/three.js?v=' + await hash('vendor/three.js');
const rapier = 'node_modules/@dimforge/rapier3d-compat/';
await copyFile(rapier + 'rapier.es.js', 'vendor/rapier.js');
await copyFile(rapier + 'LICENSE', 'vendor/rapier-LICENSE.txt');
const physics = '../vendor/rapier.js?v=' + await hash('vendor/rapier.js');
const entries = '../machines/catalogue.js?v=' + await hash('machines/catalogue.js');

// Version the files themselves, so the gallery and the workshop hit the same
// cache entry. Measure the gallery poses once, without decoding textures.
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .register(() => ({ name: 'geometry-only', loadTexture: async () => null }));
const revisions = {}, fits = {};
for (const file of (await readdir('machines')).sort()) {
  if (!/\.(glb|webp)$/.test(file)) continue;
  const bytes = await readFile('machines/' + file);
  revisions[file] = digest(bytes);
  if (!file.endsWith('.glb')) continue;
  const id = file.slice(0, -4);
  if (!machines.some(machine => machine.id === id)) continue;
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const { scene } = await loader.parseAsync(data, '');
  preparePreview(scene);
  fits[id] = previewFit(scene);
}
await build({
  entryPoints: ['src/workshop/print-worker.js'], bundle: true, minify: true,
  format: 'esm', outfile: 'assets/print-worker.js',
});
const printWorker = './assets/print-worker.js?v=' + await hash('assets/print-worker.js');
// Split the browser entries together. React is shared, while the preview's
// WebGL setup remains behind the intersection observer's dynamic import.
const { metafile, outputFiles } = await build({
  define: {
    PRINT_WORKER: JSON.stringify(printWorker),
    // String constants stay in their consuming chunks. An object define
    // would invalidate the React runtime each time a model changed.
    MACHINE_REVISIONS: JSON.stringify(JSON.stringify(revisions)),
    PREVIEW_FITS: JSON.stringify(JSON.stringify(fits)),
  },
  entryPoints: { field: 'src/field.jsx', workshop: 'src/workshop/app.jsx', gallery: 'gallery.js' },
  bundle: true, minify: true, jsx: 'automatic', splitting: true, metafile: true, write: false,
  format: 'esm', outdir: 'assets', chunkNames: 'shared-[name]-[hash]',
  plugins: [{ name: 'shared-modules', setup(builder) {
    builder.onResolve({ filter: /^(\.\.|\.|\.\/src)\/three\.js$/ }, () => ({ path: vendor, external: true }));
    builder.onResolve({ filter: /^@dimforge\/rapier3d-compat$/ }, () => ({ path: physics, external: true }));
    builder.onResolve({ filter: /machines\/catalogue\.js$/ }, () => ({ path: entries, external: true }));
  }}],
});
for (const file of outputFiles) {
  if (file.path.endsWith('.js')) await writeFile(file.path, file.contents);
}
await copyFile('node_modules/react/LICENSE', 'assets/react-LICENSE.txt');
const css = fonts + await readFile(output + '/site.css', 'utf8') +
  outputFiles.filter(file => file.path.endsWith('.css')).map(file => file.text).join('');
const { code } = await transform(css, { loader: 'css', minify: true });
await writeFile('assets/eva.css', code);
const runtime = Object.keys(metafile.outputs).find(file =>
  Object.keys(metafile.outputs[file].inputs).some(input => input.startsWith('node_modules/react-dom/')));
const pages = [html, renderToStaticMarkup(createElement(Page, { workshop: true }))];
if (runtime) {
  for (const [i, page] of pages.entries()) {
    pages[i] = page.replace('</head>', '<link rel="modulepreload" href="./' + runtime + '"/></head>');
  }
}
for (const asset of ['favicon.ico', 'favicon.svg', 'assets/eva.css', 'site.css', 'workshop.css',
  'music.js', 'assets/cruel-angels-thesis.mp3', 'navigation.js', 'assets/gallery.js', 'assets/field.js', 'assets/workshop.js']) {
  const version = await hash(asset);
  for (const [i, page] of pages.entries()) {
    pages[i] = page.replace('./' + asset + '"', './' + asset + '?v=' + version + '"');
  }
}
for (const [i, file] of ['index.html', 'machine.html'].entries()) {
  await writeFile(file, '<!doctype html>\n<!-- Generated from src/site.jsx with npm run build -->\n' + pages[i] + '\n');
}
