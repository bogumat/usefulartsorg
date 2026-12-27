import assert from 'node:assert/strict';
import { machines, rigs } from '../build/catalogue.js';
import { definitions } from '../build/definitions.js';

// Hold one preview open while a different workshop gets its model. The
// remaining previews should wait until the visitor returns to the gallery.
async function checkPreviewPriority(browser, origin) {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const held = Promise.withResolvers();
  const model = /\.glb(?:\?|$)/;
  try {
    // A failed music request should still let previews start.
    await page.route(/\.mp3(?:\?|$)/, route => route.abort());
    await page.route(model, async route => {
      await held.promise;
      await route.continue();
    }, { times: 1 });
    await page.goto(origin);
    const first = page.waitForRequest(model);
    await page.locator('.down').click();
    const path = new URL((await first).url()).pathname;
    const other = rigs.find(id => !path.endsWith('/' + definitions[id].asset + '.glb'));
    if (!other) return;
    await page.locator('.machine a.label[href$="id=' + other + '"]').click();
    await page.locator('.world canvas').waitFor();
    await page.locator('.loading').waitFor({ state: 'detached' });
    const previews = page.locator('.machine .mode').filter({ hasText: '3D' });
    assert.equal(await previews.count(), 0, 'only the held preview may be downloading');
    held.resolve();
    await previews.first().waitFor({ state: 'attached' });
    await page.waitForLoadState('networkidle');
    assert.equal(await previews.count(), 1, 'no more previews should start inside a workshop');
    await page.locator('#workshop .back').click();
    await previews.nth(1).waitFor();
    console.log('Verified quick workshop entry and preview resumption');
  } finally {
    held.resolve();
    await page.close();
  }
}

const chunk = id => new RegExp('/assets/shared-' + id + '-[A-Z0-9]{8}\\.js$');

async function checkBackgroundFiles(browser, origin, id) {
  const page = await browser.newPage();
  const music = Promise.withResolvers();
  const models = [];
  const scripts = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith('.glb')) models.push(path.split('/').pop());
    const rig = rigs.find(id => chunk(id).test(path));
    if (rig) scripts.push([rig, request.resourceType()]);
  });
  try {
    await page.route(/\.mp3(?:\?|$)/, async route => {
      await music.promise;
      await route.continue();
    });
    await page.goto(new URL('machine.html?id=' + id, origin).href, { waitUntil: 'domcontentloaded' });
    await page.locator('.world canvas').waitFor();
    await page.locator('.loading').waitFor({ state: 'detached' });
    assert.deepEqual(models, [definitions[id].asset + '.glb'], 'wait for music before fetching other models');
    assert.deepEqual(scripts, [[id, 'script']], 'wait for music before fetching other scripts');
    music.resolve();
    await page.waitForLoadState('networkidle');
    const expected = new Set(machines.map(({ id }) => (definitions[id]?.asset ?? id) + '.glb'));
    assert.deepEqual(models.sort(), [...expected].sort(), 'fetch each workshop model exactly once');
    const others = machines.filter(m => m.id !== id && definitions[m.id]);
    assert.deepEqual(scripts, [[id, 'script'], ...others.map(m => [m.id, 'fetch'])],
      'fetch the other rigs in catalogue order without importing them');
    const { serial, firstScript } = await page.evaluate(() => {
      const files = performance.getEntriesByType('resource');
      const track = files.find(r => r.name.includes('.mp3'));
      const queue = files.filter(r => r.name.includes('.glb') ||
        (r.initiatorType === 'fetch' && r.name.endsWith('.js')));
      return {
        serial: queue.slice(1).every((r, i) => r.startTime >= Math.max(track.responseEnd, queue[i].responseEnd)),
        firstScript: queue.findIndex(r => r.name.endsWith('.js')),
      };
    });
    if (others.length) assert.equal(firstScript, expected.size, 'finish all models before prefetching scripts');
    assert.ok(serial, 'each background request must wait for the previous body');
    console.log('Verified music priority and sequential workshop downloads');
  } finally {
    music.resolve();
    await page.close();
  }
}

// Use a clean tab for deliberate failed requests so they cannot mask errors
// in the normal workshop checks.
export async function checkIsolation(browser, origin) {
  if (!rigs.length) return;
  if (rigs.length > 1) await checkPreviewPriority(browser, origin);
  const [first, next] = rigs;
  await checkBackgroundFiles(browser, origin, first);
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  // Data Saver should leave every card usable without downloading previews.
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));
  const requests = new Set();
  page.on('request', request => {
    for (const id of rigs) if (chunk(id).test(request.url())) requests.add(id);
  });
  try {
    await page.route(chunk(first), route => route.abort(), { times: 1 });
    await page.goto(new URL('machine.html?id=' + first, origin).href);
    await page.getByRole('alert').filter({ hasText: 'Could not load this machine' }).waitFor();
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.locator('#workshop[data-machine="' + first + '"] .world canvas').waitFor();
    assert.deepEqual([...requests], [first], 'opening a workshop must only fetch the selected rig');
    await page.locator('.loading').waitFor({ state: 'detached' });
    await page.waitForLoadState('networkidle');
    assert.deepEqual([...requests], [first], 'Data Saver skips background scripts');
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
      .filter(r => r.name.includes('.glb')).length), 1, 'Data Saver skips background models');
    await page.locator('#workshop .back').click();
    await page.locator('.machine a.label').first().waitFor();
    await page.waitForFunction(() => document.querySelector('.machine img')?.naturalWidth > 0);
    assert.equal(await page.locator('.machine .mode').first().textContent(), 'STILL');
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
      .some(resource => resource.name.includes('/shared-turntable-'))), false);
    assert.equal(await page.locator('#workshop style').count(), 0, 'rig styles must leave with the workshop');
    if (!next) return;

    // Finish a late module after the visitor has already gone back.
    await page.route(chunk(next), route => route.fulfill({
      contentType: 'text/javascript', body: 'await new Promise(resolve => window.finishRig = resolve);',
    }));
    await page.locator('.machine a.label[href$="id=' + next + '"]').click();
    await page.waitForFunction(() => !!window.finishRig);
    await page.locator('#workshop .back').click();
    await page.evaluate(() => { window.finishRig(); return new Promise(requestAnimationFrame); });
    assert.equal(await page.locator('#workshop[data-machine]').count(), 0, 'late rig must not remount');
    console.log('Verified per-machine loading, retry, cleanup and cancelled navigation');
  } finally {
    await page.close();
  }
}
