import assert from 'node:assert/strict';
import { chromium, firefox } from 'playwright-core';
import { definitions } from '../build/definitions.js';
import { fixtures } from './suites.mjs';
import { workshop } from './workshop.mjs';

async function exercise(page, id, suite, origin) {
  const fixture = fixtures.get(id);
  const caps = definitions[id].capabilities;
  const ctx = workshop(page, id);
  const { button, canvas, state, dialog, run, speed } = ctx;
  const model = new URL('machines/' + definitions[id].asset + '.glb', origin).pathname;
  let downloads = 0;
  const recordModel = request => {
    const { pathname } = new URL(request.url());
    if (pathname === model) downloads++;
  };
  page.on('request', recordModel);
  await page.goto(new URL('machine.html?id=' + id, origin).href);
  await canvas.waitFor();
  await page.locator('.loading').waitFor({ state: 'detached' });
  page.off('request', recordModel);
  assert.equal(downloads, 1, 'the workshop should download its selected model exactly once');
  await fixture.ready?.(ctx);
  await run.waitFor();
  const initial = await page.locator('.machine-state').getAttribute('data-state');
  assert.ok(initial && !['fault', 'loading'].includes(initial), id + ' failed to initialise');

  if (suite === 'files') return fixture.files(ctx);
  // Even an operable rig with no fixture gets these checks, including
  // the Firefox smoke run. Don't require a spindle, material or time-lapse.
  if (caps.undo) assert.ok(await button('Undo').isDisabled(), 'fresh material has no history');
  if (caps.sound) assert.equal(await button('Machine sound').getAttribute('aria-pressed'), 'true');
  await canvas.press('Space');
  await button('Resume simulation').waitFor();
  await button('Help').click();
  await dialog.waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await button('Resume simulation').click();
  await state(initial);

  await fixture[suite]?.(ctx);

  // A complete reset remounts the viewer without restoring the old snapshot.
  const soundBeforeReset = caps.sound && await button('Machine sound').getAttribute('aria-pressed');
  await ctx.resetEverything();
  await fixture.ready?.(ctx);
  await state(initial);
  if (caps.speeds?.length > 1) assert.equal(await speed.inputValue(), '0');
  if (caps.undo) assert.ok(await button('Undo').isDisabled());
  if (caps.sound) assert.equal(await button('Machine sound').getAttribute('aria-pressed'), soundBeforeReset);
  if (suite === 'operation') await fixture.afterReset?.(ctx);
}

export async function runChecks(suite, origin = 'http://127.0.0.1:8000/', ids = [...fixtures.keys()]) {
  for (const id of ids) {
    assert.ok(fixtures.has(id), 'Unknown operation test ' + id);
    if (suite === 'files') assert.ok(fixtures.get(id).files, 'No files check for ' + id);
  }
  const gecko = suite === 'firefox';
  const browser = gecko ? await firefox.launch({
    // Linux CI uses Xvfb and Mesa. macOS can run headlessly.
    headless: !(process.platform === 'linux' && process.env.DISPLAY),
    firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false },
  }) : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    for (const id of ids) {
      // Isolate session storage, module caches and request interception.
      const page = await browser.newPage({
        viewport: { width: 1440, height: 950 }, deviceScaleFactor: gecko ? 1 : .5, reducedMotion: 'reduce',
      });
      page.setDefaultTimeout(gecko ? 60000 : 30000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('response', response => {
        if (response.status() >= 400) errors.push(response.status() + ' ' + response.url());
      });
      try {
        await exercise(page, id, suite, origin);
        assert.deepEqual(errors, []);
        console.log('Verified', suite, 'on', id);
      } catch (error) {
        console.error(id, await page.locator('.machine-state, .run-panel, .laser-path, .part-tip, dialog, .loading').allInnerTexts(), errors);
        throw error;
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

if (import.meta.main) {
  const [, , origin, ...ids] = process.argv;
  await runChecks('operation', origin, ids.length ? ids : undefined);
}
