// Pre-render both entry points. Each view loads its own modules on first use.
import { build, transform } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { machines, assets } from './catalogue.js';
import { definitions, checkInterfaces } from './definitions.js';
import { browserEntries, checkMachineImports, sharedModules, workshopFiles } from './modules.js';
import { checkModel } from '../validation/models.js';

// Deploy only this directory. Keep public paths stable across the source move.
const dist = 'dist/';
await checkInterfaces();
await rm(dist, { recursive: true, force: true });
for (const dir of ['assets/fonts', 'vendor', 'machines']) await mkdir(dist + dir, { recursive: true });
for (const [source, file] of [
  ['website/assets/vendor/saxes-LICENSE.txt', 'vendor/saxes-LICENSE.txt'],
  ['node_modules/svgpath/LICENSE', 'vendor/svgpath-LICENSE.txt'],
  ['node_modules/xmlchars/LICENSE', 'vendor/xmlchars-LICENSE.txt'],
  ['LICENSE.md', 'assets/usefularts-LICENSE.txt'], ['NOTICE.md', 'assets/usefularts-NOTICE.txt'],
  ['CNAME', 'CNAME'], ['website/assets/vendor/LICENSE.txt', 'vendor/LICENSE.txt'],
  ['website/evangelion/LICENSE', 'assets/evangelion-LICENSE.txt'],
  ['website/assets/cruel-angels-thesis.mp3', 'assets/cruel-angels-thesis.mp3'],
  ...['favicon.ico','favicon.svg'].map(name => ['website/assets/' + name, name]),
]) await copyFile(source, dist + file);
await build({
  entryPoints: ['website/styles/site.css', 'website/styles/workshop.css', 'website/navigation.js'],
  outbase: 'website', entryNames: '[name]', outdir: dist, format: 'esm', minify: true,
});
await writeFile(dist + '.nojekyll', '');
await writeFile(dist + 'machines/catalogue.js', 'export const machines = ' + JSON.stringify(machines) + ';\n');

const output = 'node_modules/.cache/usefularts';
await build({
  entryPoints: ['website/pages/site.jsx'], bundle: true, packages: 'external',
  platform: 'node', format: 'esm', jsx: 'automatic', outdir: output,
  outExtension: { '.js': '.mjs' },
});
const { Page } = await import(pathToFileURL(output + '/site.mjs'));
const html = renderToStaticMarkup(createElement(Page));
const faces = [
  ['share-tech-mono', 'latin-400'], ['league-gothic', 'latin-400'],
  ['newsreader', 'latin-700'], ['barlow-condensed', 'latin-700'], ['shippori-mincho-b1', '800'],
];
// The two headings span seven Fontsource files. Serve the small merged
// subset (tools/build/subset-headings.py) and keep discovery for new text.
const headings = '実用技術工作機械';
const glyphs = [...new Set(html.match(/\p{Script=Han}/gu))].filter(c => !headings.includes(c)).map(c => c.codePointAt(0));
const unicodeRange = codes => codes.map(n => 'U+' + n.toString(16)).join(',');
await copyFile('website/assets/shippori-headings.woff2', dist + 'assets/fonts/shippori-headings.woff2');
let fonts = `@font-face{font-family:"Shippori Mincho B1";font-style:normal;font-display:swap;font-weight:800;
  unicode-range:${unicodeRange([...headings].map(c => c.codePointAt(0)))};
  src:url(./fonts/shippori-headings.woff2) format('woff2')}`;
for (const [family, variant] of faces) {
  const dir = 'node_modules/@fontsource/' + family;
  await copyFile(dir + '/LICENSE', dist + 'assets/fonts/' + family + '-LICENSE.txt');
  const css = await readFile(dir + '/' + variant + '.css', 'utf8');
  for (const face of css.match(/@font-face\s*{[^}]*}/g)) {
    const ranges = [...face.matchAll(/U\+([0-9a-f]+)(?:-([0-9a-f]+))?/gi)];
    const used = glyphs.filter(x => ranges.some(([,a,b=a]) => x >= parseInt(a,16) && x <= parseInt(b,16)));
    if (ranges.length && !used.length) continue;
    const file = face.match(/files\/([^)]*?\.woff2)/)[1];
    await copyFile(dir + '/files/' + file, dist + 'assets/fonts/' + file);
    fonts += face.replace(/src:[^;]+;/, "src:url(./fonts/" + file + ") format('woff2');")
      .replace(/unicode-range:[^;]+;/,'unicode-range:' + unicodeRange(used) + ';');
  }
}
// Both pages share a single local Three.js build. Keep the machine catalogue
// external so a metadata edit doesn't invalidate the 3D engine.
const digest = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 10);
const hash = async path => digest(await readFile(dist + path));
await build({
  entryPoints: ['engine/rendering/three.js'], bundle: true, format: 'esm', minify: true,
  outfile: dist + 'vendor/three.js', banner: { js: '/*! Three.js r180 and Meshoptimizer. See LICENSE.txt. */' },
});
const vendor = '../vendor/three.js?v=' + await hash('vendor/three.js');
const rapier = 'node_modules/@dimforge/rapier3d-compat/';
await copyFile(rapier + 'rapier.es.js', dist + 'vendor/rapier.js');
await copyFile(rapier + 'LICENSE', dist + 'vendor/rapier-LICENSE.txt');
const physics = '../vendor/rapier.js?v=' + await hash('vendor/rapier.js');
const entries = '../machines/catalogue.js?v=' + await hash('machines/catalogue.js');

// Version the files themselves, so the gallery and the workshop hit the same
// cache entry. Measure the gallery poses once, without decoding textures.
const revisions = {}, fits = {};
for (const [file, path] of assets) {
  const bytes = await readFile(path);
  if (file.endsWith('.webp') && (bytes.toString('ascii',0,4) !== 'RIFF' || bytes.toString('ascii',8,12) !== 'WEBP'))
    throw Error(file + ': invalid WebP poster');
  if (file.endsWith('.glb')) {
    const id = file.slice(0, -4);
    const fit = await checkModel(file, bytes, Object.values(definitions).find(spec => spec.asset === id));
    if (machines.some(machine => machine.id === id)) fits[id] = { ...fit, bytes: bytes.length };
  }
  if (/\.(glb|webp)$/.test(file)) revisions[file] = digest(bytes);
  await writeFile(dist + 'machines/' + file, bytes);
}
// Only the workshop uses React in the browser. The preview's WebGL setup
// remains behind the intersection observer's dynamic import.
const { metafile, outputFiles } = await build({
  define: {
    // String constants stay in their consuming chunks. An object define
    // would invalidate the React runtime each time a model changed.
    RAPIER_URL: JSON.stringify(physics),
    MACHINE_REVISIONS: JSON.stringify(JSON.stringify(revisions)),
    PREVIEW_FITS: JSON.stringify(JSON.stringify(fits)),
  },
  entryPoints: browserEntries,
  bundle: true, minify: true, jsx: 'automatic', splitting: true, metafile: true, write: false,
  format: 'esm', outdir: dist + 'assets', chunkNames: 'shared-[name]-[hash]',
  plugins: [sharedModules({ vendor, entries })],
});
checkMachineImports(metafile);
// A second copy can break instanceof checks across GLB and workshop meshes.
if (Object.keys(metafile.inputs).some(path => path.startsWith('node_modules/three/build/'))) {
  throw Error('Import Three.js through engine/rendering/three.js to share the gallery runtime');
}
// Chunk names are known only after bundling. Keep the list in the workshop
// entry, which gets its own content hash below, off the initial page.
const shell = dist + 'assets/workshop.js';
const files = workshopFiles(metafile.outputs, shell);
for (const file of outputFiles) {
  if (!file.path.endsWith('.js')) continue;
  const body = file.path === resolve(shell)
    ? 'const WORKSHOP_FILES=' + JSON.stringify(files) + ';\n' + file.text
    : file.contents;
  await writeFile(file.path, body);
}
await copyFile('node_modules/react/LICENSE', dist + 'assets/react-LICENSE.txt');
const css = fonts + await readFile(output + '/site.css', 'utf8') +
  outputFiles.filter(file => file.path.endsWith('.css')).map(file => file.text).join('');
const { code } = await transform(css, { loader: 'css', minify: true });
await writeFile(dist + 'assets/eva.css', code);
const pages = [html, renderToStaticMarkup(createElement(Page, { workshop: true }))];
for (const asset of ['favicon.ico', 'favicon.svg', 'assets/eva.css', 'site.css', 'workshop.css',
  'assets/cruel-angels-thesis.mp3', 'navigation.js',
  ...Object.keys(browserEntries).map(name => 'assets/' + name + '.js')]) {
  const version = await hash(asset);
  for (const [i, page] of pages.entries()) {
    pages[i] = page.replaceAll('./' + asset + '"', './' + asset + '?v=' + version + '"');
  }
}
for (const [i, file] of ['index.html', 'machine.html'].entries()) {
  await writeFile(dist + file, '<!doctype html>\n<!-- Generated from website/pages/site.jsx with npm run build -->\n' + pages[i] + '\n');
}
