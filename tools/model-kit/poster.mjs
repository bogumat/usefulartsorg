// Render the exact gallery angle and lighting without starting a web server.
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';

const id = process.argv[2];
if (!/^(_template|[a-z0-9]+(-[a-z0-9]+)*)$/.test(id)) throw Error('Usage: npm run poster -- machine-id');
const root = 'machines/' + id + '/';
const manifest = JSON.parse(await readFile(root + 'manifest.json', 'utf8'));
const model = await readFile(root + 'assets/model.glb');
const { outputFiles } = await build({ entryPoints: ['website/gallery/turntable.js'], write: false,
  format: 'iife', globalName: 'turntable', bundle: true, platform: 'browser' });
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  await page.route('**/*', route => route.request().url().endsWith('.glb')
    ? route.fulfill({ body: model, contentType: 'model/gltf-binary' })
    : route.fulfill({ body: '<canvas width="1200" height="900"></canvas>', contentType: 'text/html' }));
  await page.goto('http://localhost/');
  await page.addScriptTag({ content: outputFiles[0].text });
  const webp = await page.evaluate(async ({ id, azimuth = 30, elevation = 18 }) => {
    const draw = await turntable.loadMachine(id);
    const canvas = document.querySelector('canvas');
    draw(canvas, azimuth, elevation);
    return canvas.toDataURL('image/webp', .93).split(',')[1];
  }, manifest);
  await writeFile(root + 'assets/preview.webp', Buffer.from(webp, 'base64'));
} finally {
  await browser.close();
}
