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
      if (['unimat-3','sherline-5400','bambu-p1p','xtool-d1'].includes(id)) {
        const canvas = page.locator('.world canvas');
        const panel = page.locator('.panel-scroll');
        const run = page.locator('.run-panel');
        const sections = await panel.locator('.section-name').allTextContents();
        const expected = ['Axes', 'Tool', 'Material'];
        if (id !== 'bambu-p1p') expected.push('Setup');
        if (id === 'bambu-p1p' || id === 'xtool-d1') expected.push('Job');
        assert.deepEqual(sections, [...expected, 'Output']);
        assert.equal(await button('Highlights').getAttribute('aria-pressed'), 'true');
        await button('Work').click();
        await canvas.press('Space');
        await button('Resume simulation').waitFor();
        assert.ok(await page.getByLabel('X position', {exact:true}).isDisabled());
        if (id !== 'xtool-d1') assert.ok(await page.locator('.configuration button').isDisabled());
        await button('Zoom out').click();
        await button('Zoom in').click();
        await button('Bench').click();
        assert.equal(await button('Bench').getAttribute('aria-pressed'), 'true');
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
        await page.setViewportSize({ width: 1440, height: 950 });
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
      if (id === 'unimat-3') {
        const cabinet = button('Cabinet');
        const enclosure = page.getByRole('group', { name: 'Enclosure' });
        await enclosure.waitFor();
        assert.equal(await cabinet.getAttribute('aria-pressed'), 'true');
        for (const name of ['Gauge', 'Work', 'Tools']) {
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
      if (id === 'bambu-p1p') {
        await button('Rear').click();
        await button('Switch off').click();
        await page.locator('.machine-state[data-state=off]').waitFor();
        await button('Switch on').click();
        await button('Toolhead').click();
        await button('Remove cover').click();
        await page.locator('.machine-state[data-state=blocked]').waitFor();
        await button('Refit cover').click();
        await page.locator('.machine-state[data-state=ready]').waitFor();
      } else if (id === 'xtool-d1') {
        const jog = page.getByLabel('Jog distance', {exact:true});
        await jog.fill('500');
        await jog.press('Enter');
        await page.waitForFunction(() => document.querySelector('[aria-label="Jog distance"]').value === '300');
        await button('Focus arm').click();
        await page.locator('.machine-state[data-state=blocked]').waitFor();
        await button('Fold arm').click();
        await page.locator('.machine-state[data-state=ready]').waitFor();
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
