import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';

const origin = process.argv[2] || 'http://127.0.0.1:8000/';
const output = process.argv[3];
if (output) await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(30000);
  page.on('pageerror', e => { errors.push(e.message); console.error(e); });
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
  await page.goto(origin);
  const button = name => page.getByRole('button', { name, exact: true });
  await page.locator('.down').click();
  const cards = page.locator('.machine a.label');
  await cards.first().waitFor();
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
    if (id === 'bambu-p1p') await page.locator('.printer-job .section-toggle[title*="Spiral vase"]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const title = await page.title();
    assert.match(title, / · Useful Arts$/);
    assert.equal(page.url(), url);
    if (output) {
      await page.screenshot({ path: output + '/' + id + '.png', animations: 'disabled' });
      await writeFile(output + '/' + id + '.txt', await page.locator('#workshop').innerText());
    }
    if (await page.locator('.workspace').count()) {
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
      if (id === 'unimat-3') {
        const cabinet = button('Cabinet');
        const enclosure = page.getByRole('group', { name: 'Enclosure' });
        await enclosure.waitFor();
        assert.equal(await cabinet.getAttribute('aria-pressed'), 'true');
        for (const name of ['Gauge', 'Cut view', 'Tools']) {
          await button(name).click();
          await page.locator('.viewbar button[aria-pressed=true]').filter({ hasText: name }).waitFor();
          assert.equal(await cabinet.getAttribute('aria-pressed'), 'true');
          await button(name === 'Gauge' ? 'Park' : 'Fit machine').click();
          await enclosure.waitFor();
        }
        await cabinet.click();
        await enclosure.waitFor({ state: 'detached' });
        await button('Gauge').click();
        await button('Park').click();
        assert.equal(await cabinet.getAttribute('aria-pressed'), 'false');
      }
      const view = { 'sherline-5400': 'CNC', 'bambu-p1p': 'Display', 'xtool-d1': 'Head' }[id];
      if (view) {
        await button(view).click();
        await page.locator('button[aria-pressed=true]').filter({ hasText: view }).first().waitFor();
      }
    }
    await page.locator('#workshop .back').click();
    await page.waitForURL('**/#machines');
    await cards.first().waitFor();
    console.log('Verified', title);
  }
  await page.goto(links.find(url => url.endsWith('id=sherline-5400')) ?? links[0]);
  await page.locator('.world canvas').waitFor();
  await page.locator('.loading').waitFor({ state: 'detached' });
  if (links.some(url => url.endsWith('id=sherline-5400'))) {
    assert.equal(await button('CNC').getAttribute('aria-pressed'), 'true', 'restore setup on direct load');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
