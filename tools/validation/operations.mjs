import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const origin = process.argv[2] || 'http://127.0.0.1:8000/';
const machines = ['unimat-3', 'sherline-5400', 'xtool-d1', 'bambu-p1p'];
const selected = process.argv.slice(3);
for (const id of selected) assert.ok(machines.includes(id), 'Unknown operation test ' + id);
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });

async function exercise(page, id) {
  const printer = id === 'bambu-p1p', laser = id === 'xtool-d1', mill = id === 'sherline-5400';
  const button = name => page.getByRole('button', { name, exact: true });
  const state = name => page.locator('.machine-state[data-state="' + name + '"]').waitFor();
  const dialog = page.getByRole('dialog');
  const run = page.locator('.run-panel');
  const primary = run.locator('.primary');
  const speed = run.locator('#time-scale');
  const progress = () => run.locator('progress').evaluate(node => node.position);
  const advancePast = value => page.waitForFunction(previous =>
    document.querySelector('.run-panel progress')?.position > previous, value);
  async function checkFrozen(reason) {
    const held = await progress();
    // Observe more than one UI refresh. All positive waits follow the UI itself.
    await page.waitForTimeout(220);
    assert.equal(await progress(), held, reason + ' must freeze progress');
    return held;
  }
  async function reset(name) {
    await button('Reset').click();
    await dialog.getByRole('button', { name }).click();
    await dialog.waitFor({ state: 'hidden' });
  }

  await page.goto(new URL('machine.html?id=' + id, origin).href);
  const canvas = page.locator('.world canvas');
  await canvas.waitFor();
  await page.locator('.loading').waitFor({ state: 'detached' });
  if (mill) await page.locator('#tool').selectOption({ label: '6 mm end mill' });
  if (printer) {
    await page.locator('.printer-job .section-toggle[title*="Spiral vase"]').waitFor();
    await speed.fill('6'); // Allow time for interaction after heating and priming.
    await run.locator('#time-scale[aria-valuetext="60×"]').waitFor();
  }
  await state('ready');
  assert.ok(await button('Undo').isDisabled(), 'fresh material has no history');
  const sound = button('Machine sound');
  assert.equal(await sound.getAttribute('aria-pressed'), 'false');
  await sound.click();
  await page.locator('[aria-label="Machine sound"][aria-pressed=true]').waitFor();
  await primary.click();
  await state('running');
  await advancePast(printer ? .02 : 0);

  await page.keyboard.press('Space');
  await button('Resume simulation').waitFor();
  assert.ok(await primary.isDisabled(), 'simulation pause locks the running operation');
  const paused = await checkFrozen('Space');
  await button('Resume simulation').click();
  await state('running');
  await advancePast(paused);

  await sound.click();
  await button('Help').click();
  await dialog.waitFor();
  const reading = await checkFrozen('Help');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await state('running');
  await advancePast(reading);

  // Leave an attached, resumable print. Finish each subtractive operation.
  if (printer) {
    await run.getByRole('button', { name: 'Pause', exact: true }).click();
    await state('paused');
    await button('Pause simulation').waitFor();
  } else {
    await speed.press('End');
    await state('complete');
  }
  const material = printer ? button('Flex plate') : laser ? button('Take piece')
    : page.locator('output').filter({ hasText: /[\d.]+ mm³ removed/ });
  const readMaterial = () => printer ? progress() : material.innerText();
  await material.waitFor();
  const original = await readMaterial();
  await reset(/^Reset machine/);
  await state(printer ? 'paused' : laser ? 'complete' : mill ? 'blocked' : 'ready');
  assert.equal(await readMaterial(), original, 'machine reset must preserve work');

  await reset(/^Reset material/);
  await material.waitFor({ state: 'hidden' });
  if (printer) assert.equal(await progress(), 0, 'clearing the plate resets print progress');
  await button('Undo').click();
  await material.waitFor();
  assert.equal(await readMaterial(), original, 'undo must restore the previous workpiece');
  if (laser) {
    // Taking the workpiece loads the shared engine for the first time.
    // Fail both startup attempts, then recover without reloading the page.
    const url = '**/vendor/rapier.js*', requests = [];
    const offline = route => {
      requests.push(route.request().url());
      return route.abort();
    };
    await page.route(url, offline);
    await material.click();
    await button('Retry physics').waitFor();
    assert.equal(new Set(requests).size, 2, 'retry must bypass the failed module URL');
    await page.unroute(url, offline);
    await button('Retry physics').click();
    await run.locator('.physics-note').waitFor({ state:'detached' });
    await button('Undo').click();
    await material.waitFor();
    console.log('Verified automatic retry, basic physics and recovery in the same workshop');
  }
  if (printer) {
    await state('paused');
    await primary.filter({ hasText: 'Resume' }).waitFor();
  } else {
    // A second undo reverses just the original cut or engraving.
    await button('Undo').click();
    await material.waitFor({ state: 'hidden' });
    assert.ok(await button('Undo').isDisabled(), 'the single pass should now be undone');
  }

  if (mill) {
    // The job and the simulation can be paused independently. Help must
    // not discard the program cursor or replace the operator's cutter.
    await button('CNC').click();
    await page.locator('#tool').selectOption({ label: '2 mm end mill' });
    await speed.press('Home');
    await page.getByLabel('G-code file', { exact: true }).setInputFiles({
      name: 'test.nc', mimeType: 'text/plain',
      buffer: Buffer.from('G21 G90\nM3 S1200\nG1 Z-1 F60\nG1 X15 F60\nG0 Z4\nM5\nM30'),
    });
    await button('Preview test.nc').click();
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await primary.click();
    await state('running');
    await advancePast(.01);
    await button('Help').click();
    await dialog.waitFor();
    const line = await checkFrozen('Help during CNC');
    await page.keyboard.press('Escape');
    await advancePast(line);
    await primary.click();
    await state('paused');
    await button('Pause simulation').click();
    await button('Resume simulation').click();
    await checkFrozen('physical hold survives simulation resume');
    await primary.click();
    await speed.press('End');
    await state('complete');
    await material.waitFor();
    assert.equal(await page.locator('#tool').inputValue(), '2 mm end mill');
    await canvas.press('Control+z');
    await material.waitFor({ state: 'hidden' });
    console.log('Verified local G-code, preview, independent pauses and keyboard undo');
  }

  // A complete reset remounts the viewer without restoring its old snapshot.
  const oldCanvas = await canvas.elementHandle();
  await button('Reset').click();
  await dialog.getByRole('button', { name: /^Reset everything/ }).click();
  await button('Discard and reset').click();
  await page.waitForFunction(node => !node.isConnected, oldCanvas);
  await page.locator('.loading').waitFor({state: 'detached'});
  await state(mill ? 'blocked' : 'ready');
  assert.equal(await speed.inputValue(), '0');
  assert.ok(await button('Undo').isDisabled());
  if (mill) assert.equal(await button('CNC').getAttribute('aria-pressed'), 'false');
  if (printer) assert.equal(await progress(), 0);
}

try {
  // Functional checks can use fewer pixels on software-rendered runners.
  // browser.mjs retains full-resolution desktop and mobile screenshots.
  const page = await browser.newPage({
    viewport: { width: 1440, height: 950 }, deviceScaleFactor: 0.5, reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + response.url());
  });
  for (const id of selected.length ? selected : machines) {
    try {
      await exercise(page, id);
      assert.deepEqual(errors, []);
      console.log('Verified operation, pause, help, reset and undo on', id);
    } catch (error) {
      console.error(id, await page.locator('.machine-state, .run-panel, dialog, .loading').allInnerTexts(), errors);
      throw error;
    }
  }
} finally {
  await browser.close();
}
