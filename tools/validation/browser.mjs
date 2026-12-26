import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';

import { fixtures } from './suites.mjs';
import { definitions } from '../build/definitions.js';
import { workshop } from './workshop.mjs';

export async function gallery(origin = 'http://127.0.0.1:8000/', output) {
  if (output) await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', args: [
    '--enable-unsafe-swiftshader', '--mute-audio', '--autoplay-policy=document-user-activation-required',
  ] });
  const errors = [];
  try {
    const desktop = { width: 1440, height: 950 };
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(30000);
    page.on('pageerror', e => { errors.push(e.message); console.error(e); });
    page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
    const requests = [];
    const record = request => requests.push(new URL(request.url()).pathname);
    page.on('request', record);
    await page.goto(origin);
    const fieldReady = () => page.waitForFunction(() => {
      const canvas = document.querySelector('#field canvas');
      return canvas && canvas.width === canvas.clientWidth;
    });
    await fieldReady();
    const cards = page.locator('.machine a.label');
    await cards.first().waitFor();
    await page.waitForLoadState('networkidle');
    const musicRequests = () => requests.filter(path => path.endsWith('.mp3')).length;
    assert.equal(musicRequests(), 1, 'load the music before any gesture can unlock playback');
    assert.deepEqual(requests.filter(path => /\.(glb|webp)$|\/shared-turntable-/.test(path)), [],
      'opening the page should not load any models, posters or the preview renderer');
    assert.ok(await page.evaluate(() => {
      const files = performance.getEntriesByType('resource');
      const music = files.find(file => file.name.includes('.mp3'));
      const workshop = files.find(file => file.name.includes('/assets/workshop.js'));
      return workshop?.startTime >= music?.responseEnd;
    }), 'shared workshop code should warm up only after the track downloads');
    await page.setViewportSize(desktop);
    await fieldReady();
    const button = name => page.getByRole('button', { name, exact: true });
    await page.locator('.down').focus();
    await page.locator('.stage img').first().evaluate(image => image.decode());
    assert.equal(requests.some(path => path.endsWith('.glb')), false,
      'the first still should be available before navigating or fetching 3D models');
    await page.locator('.down').click();
    await button('Mute music').waitFor();
    const links = await cards.evaluateAll(nodes => nodes.map(n => n.href));
    assert.ok(links.length);
    for (const [i, url] of links.entries()) {
      const id = new URL(url).searchParams.get('id');
      await cards.nth(i).scrollIntoViewIfNeeded();
      await page.locator('.machine .mode').nth(i).filter({ hasText: '3D' }).waitFor();
      await cards.nth(i).click();
      await page.locator('.world canvas').waitFor();
      await page.locator('.loading').waitFor({ state: 'detached' });
      assert.equal(await page.locator('.world canvas').count(), 1);
      const fixture = fixtures.get(id);
      const ctx = workshop(page, id);
      await fixture?.ready?.(ctx);
      await page.evaluate(() => document.fonts.ready);
      const title = await page.title();
      assert.match(title, / · Useful Arts$/);
      assert.equal(page.url(), url);
      if (output) {
        await page.screenshot({ path: output + '/' + id + '.png', animations: 'disabled' });
        await writeFile(output + '/' + id + '.txt', await page.locator('#workshop').innerText());
      }
      if (fixture) {
        const { capabilities, axes } = definitions[id];
        await ctx.run.waitFor();
        {
          const canvas = page.locator('.world canvas');
          const panel = page.locator('.panel-scroll');
          const run = page.locator('.run-panel');
          const sections = await panel.locator('.section-name').allTextContents();
          if (fixture.sections) assert.deepEqual(sections, fixture.sections);
          assert.equal(await button('Highlights').getAttribute('aria-pressed'), 'true');
          if (capabilities.workView) await button('Work').click();
          await canvas.press('Space');
          await button('Resume simulation').waitFor();
          if (axes.some(axis => axis.id === 'X')) assert.ok(await page.getByLabel('X position', {exact:true}).isDisabled());
          if (capabilities.configuration) assert.ok(await page.locator('.configuration button').isDisabled());
          await button('Zoom out').click();
          await button('Zoom in').click();
          if (capabilities.bench) {
            await button('Bench').click();
            assert.equal(await button('Bench').getAttribute('aria-pressed'), 'true');
          }
          await button('Fit machine').click();
          await button('Help').click();
          await page.keyboard.press('Escape');
          await button('Resume simulation').click();
          await canvas.press('Tab');
          await button('Show controls').waitFor();
          await canvas.press('Tab');
          await button('Hide controls').waitFor();
          await button('Reset').click();
          await page.getByRole('button', { name: /^Reset everything/ }).click();
          await button('Cancel').click();
          await button('Close').click();
          await page.setViewportSize({ width: 390, height: 844 });
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          await run.waitFor();
          const box = await run.boundingBox();
          await panel.evaluate(el => el.scrollTop = el.scrollHeight);
          assert.deepEqual(await run.boundingBox(), box, 'Run stays pinned');
          assert.ok(box.y + box.height <= 845, 'Run stays within the mobile screen');
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No page overflow');
          await panel.evaluate(el => el.scrollTop = 0);
          if (output) await page.screenshot({ path: output + '/' + id + '-mobile.png', animations: 'disabled' });
          await page.setViewportSize(desktop);
        }
        const section = page.locator('.section-toggle').first();
        if (await section.count()) {
          await section.click();
          assert.equal(await section.getAttribute('aria-expanded'), 'false');
          await section.click();
        }
        await button('Hide controls').click();
        await button('Show controls').click();
        await button('Help').click();
        await page.locator('dialog').waitFor();
        await page.keyboard.press('Escape');
        await fixture.gallery?.(ctx);
      }
      await page.locator('#workshop .back').click();
      await page.waitForURL('**/#machines');
      await cards.first().waitFor();
      await fieldReady();
      console.log('Verified', title);
    }
    assert.equal(musicRequests(), 1, 'opening workshops must reuse the loop');
    await button('Mute music').click();
    await page.reload({ waitUntil: 'networkidle' });
    await button('Unmute music').waitFor();
    assert.equal(musicRequests(), 1, 'a saved mute must skip the download');
    await page.goto(links[0], { waitUntil: 'networkidle' });
    assert.equal(musicRequests(), 1, 'a muted direct visit must skip the preload too');
    await button('Unmute music').click();
    await button('Mute music').waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(musicRequests(), 3, 'unmute and direct reload should each request the track once');
    page.off('request', record);
    for (const [id, fixture] of fixtures) {
      if (!fixture.restored) continue;
      await page.goto(new URL('machine.html?id=' + id, origin).href);
      await page.locator('.world canvas').waitFor();
      await page.locator('.loading').waitFor({ state: 'detached' });
      await fixture.restored(workshop(page, id));
    }
    assert.deepEqual(errors, []);
    await (await import('./isolation.mjs')).checkIsolation(browser, origin);
  } finally {
    await browser.close();
  }
}

if (import.meta.main) await gallery(process.argv[2], process.argv[3]);
