// Pre-render the page for static hosting. Mount only the live field in the browser.
import { build, transform } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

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
await build({
  entryPoints: ['src/field.jsx'], bundle: true, minify: true, jsx: 'automatic',
  platform: 'browser', format: 'esm', outdir: output,
});
await copyFile(output + '/field.js', 'assets/field.js');
await copyFile('node_modules/react/LICENSE', 'assets/react-LICENSE.txt');
const css = fonts + await readFile(output + '/site.css', 'utf8') + await readFile(output + '/field.css', 'utf8');
const { code } = await transform(css, { loader: 'css', minify: true });
await writeFile('assets/eva.css', code);
const sharedAssets = ['favicon.ico', 'favicon.svg', 'assets/eva.css'];
const catalogue = await readFile('machines/catalogue.js');
let page = html;
for (const asset of [...sharedAssets, 'site.css', 'gallery.js', 'assets/field.js']) {
  const digest = createHash('sha256').update(await readFile(asset));
  if (asset === 'gallery.js') digest.update(catalogue);
  const version = digest.digest('hex').slice(0, 10);
  page = page.replace('./' + asset + '"', './' + asset + '?v=' + version + '"');
}
await writeFile('index.html', '<!doctype html>\n<!-- Generated from src/site.jsx with npm run build -->\n' + page + '\n');

// Both pages share a single local Three.js build. Keep the machine catalogue
// external so editing a gallery entry never needs a rebuild.
const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex').slice(0, 10);
await build({
  entryPoints: ['src/three.js'], bundle: true, format: 'esm', minify: true,
  outfile: 'vendor/three.js', banner: { js: '/*! Three.js r180 and Meshoptimizer. See LICENSE.txt. */' },
});
const vendor = '../vendor/three.js?v=' + await hash('vendor/three.js');
const rapier = 'node_modules/@dimforge/rapier3d-compat/';
await copyFile(rapier + 'rapier.es.js', 'vendor/rapier.js');
await copyFile(rapier + 'LICENSE', 'vendor/rapier-LICENSE.txt');
const physics = '../vendor/rapier.js?v=' + await hash('vendor/rapier.js');
const entries = '../machines/catalogue.js?v=' + createHash('sha256').update(catalogue).digest('hex').slice(0, 10);
await build({
  entryPoints: ['src/workshop/print-worker.js'], bundle: true, minify: true,
  format: 'esm', outfile: 'assets/print-worker.js',
});
const printWorker = './assets/print-worker.js?v=' + await hash('assets/print-worker.js');
await build({
  define: { PRINT_WORKER: JSON.stringify(printWorker) },
  entryPoints: ['src/workshop/app.jsx'], bundle: true, minify: true, jsx: 'automatic',
  format: 'esm', outfile: 'assets/workshop.js',
  plugins: [{ name: 'shared-modules', setup(builder) {
    builder.onResolve({ filter: /^\.\.\/three\.js$/ }, () => ({ path: vendor, external: true }));
    builder.onResolve({ filter: /^@dimforge\/rapier3d-compat$/ }, () => ({ path: physics, external: true }));
    builder.onResolve({ filter: /machines\/catalogue\.js$/ }, () => ({ path: entries, external: true }));
  }}],
});
let workshop = await readFile('src/machine.html', 'utf8');
for (const asset of [...sharedAssets, 'workshop.css', 'assets/workshop.js']) {
  workshop = workshop.replace('./' + asset + '"', './' + asset + '?v=' + await hash(asset) + '"');
}
await writeFile('machine.html', workshop);
