import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const origin = process.argv[2] || 'http://127.0.0.1:8000/';
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const rectangle = '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="30mm" viewBox="0 0 40 30">' +
  '<rect width="40" height="30"/></svg>';
const circle = '0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n8\n0\n10\n0\n20\n0\n40\n15\n0\nENDSEC\n0\nEOF\n';
const gcode = 'G21 G90\nM4 S1000\nG1 F300\n' + 'X25\nY15\nX0\nY0\n'.repeat(5) + 'M5\nM2\n';

async function exercise(page) {
  const button = name => page.getByRole('button', { name, exact: true });
  const canvas = page.locator('.world canvas');
  const job = page.locator('.laser-path');
  const primary = page.locator('.laser-run .primary');
  const state = name => page.locator('.machine-state[data-state="' + name + '"]').waitFor();
  const parts = button('Parts · 1');

  async function reset() {
    const old = await canvas.elementHandle();
    await button('Reset').click();
    await page.getByRole('dialog').getByRole('button', { name: /^Reset everything/ }).click();
    await button('Discard and reset').click();
    await page.waitForFunction(node => !node.isConnected, old);
    await page.locator('.loading').waitFor({ state: 'detached' });
    await state('ready');
    assert.equal(await parts.count(), 0);
  }

  async function upload(name, mimeType, text) {
    await job.getByLabel('Laser file', { exact: true }).waitFor({ state: 'attached' });
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('Upload').click()]);
    await chooser.setFiles({ name, mimeType, buffer: Buffer.from(text) });
    await page.waitForFunction(file => {
      const job = document.querySelector('.laser-path');
      return job.innerText.includes(file) || [...job.querySelectorAll('option:checked')].some(o => o.text.includes(file));
    }, name);
    assert.equal(await job.getByRole('alert').count(), 0, name);
  }

  async function cut() {
    await button('Cut').click();
    await job.getByRole('button', { name:'Cut', exact:true, pressed:true }).waitFor();
    await page.locator('#time-scale').press('End');
    await page.locator('#time-scale[aria-valuetext="100×"]').waitFor();
    await primary.click();
    await state('complete');
    await parts.waitFor();
    assert.equal(await button('Take disc').count(), 0, 'a through-cut must release a loose part automatically');
  }

  async function inspect() {
    await parts.click();
    await button('Delete part').waitFor();
    const actions = page.locator('.part-actions');
    const label = await actions.locator('[aria-live]').innerText();
    await page.keyboard.press('Escape');
    await actions.waitFor({ state: 'detached' });
    return label;
  }

  async function dragDisc() {
    const work = button('Work');
    if (await work.getAttribute('aria-pressed') !== 'true') await work.click();
    // Work centres the blank. Pick its lower half, clear of the parked laser.
    const { x, y, width, height } = await canvas.boundingBox();
    const cx = x + width / 2, cy = y + height * .65;
    await page.mouse.move(cx, cy);
    await page.locator('.part-tip').filter({ hasText: 'Drag to move' }).waitFor();
    await page.mouse.down();
    try {
      await page.mouse.move(cx + 80, cy, { steps: 8 });
      await page.locator('.run-panel .undo[title="Release the held part"]:disabled').waitFor();
    } finally {
      await page.mouse.up();
    }
    await page.locator('.run-panel .undo:enabled').waitFor();
    assert.equal(await page.locator('.part-actions').count(), 0, 'dragging must not open inspection');
  }

  await page.goto(new URL('machine.html?id=xtool-d1', origin).href);
  await canvas.waitFor();
  await page.locator('.loading').waitFor({ state: 'detached' });
  await state('ready');
  await cut();
  assert.match(await inspect(), /Disc/i);
  await dragDisc();
  console.log('Verified automatic disc release, inspection and dragging');

  await reset();
  await upload('rectangle.svg', 'image/svg+xml', rectangle);
  await cut();
  assert.match(await inspect(), /Cutout/i, 'the uploaded outline must replace the circle');
  console.log('Verified a local SVG cut released a part');

  await reset();
  await upload('circle.dxf', 'application/dxf', circle);
  await cut();
  assert.match(await inspect(), /Cutout/i);
  await reset();
  await upload('outline.gcode', 'text/plain', gcode);
  await button('Eject card').click();
  await state('blocked');
  assert.ok(await primary.isDisabled());
  await button('Insert card').click();
  await button('Eject card').waitFor();
  await state('ready');
  await page.locator('#time-scale').press('End');
  await page.locator('#time-scale[aria-valuetext="100×"]').waitFor();
  await primary.click();
  await state('complete');
  assert.match(await inspect(), /Cutout/i);
  console.log('Verified DXF and laser G-code uploads and card handling');
}

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 950 }, deviceScaleFactor: 0.5, reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + response.url());
  });
  try {
    await exercise(page);
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(await page.locator('.machine-state, .run-panel, .laser-path, .part-tip, dialog, .loading').allInnerTexts(), errors);
    throw error;
  }
} finally {
  await browser.close();
}
