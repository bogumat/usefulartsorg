import assert from 'node:assert/strict';
import { rigs } from '../build/catalogue.js';

// Use a clean tab for deliberate failed requests so they cannot mask errors
// in the normal workshop checks.
export async function checkIsolation(browser, origin) {
  if (!rigs.length) return;
  const [first, next] = rigs;
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const chunk = id => new RegExp('/assets/shared-' + id + '-[A-Z0-9]{8}\\.js$');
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
    await page.locator('#workshop .back').click();
    await page.locator('.machine a.label').first().waitFor();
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
