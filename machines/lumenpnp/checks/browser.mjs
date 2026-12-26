import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'three/addons/libs/fflate.module.js';

export const sections = ['Job', 'Setup', 'Material', 'Tool', 'Axes'];

async function steps({ button, state, progress, advancePast }, count) {
  for (let i = 0; i < count; i++) {
    const before = await progress();
    await button('Step').click();
    await advancePast(before);
    await state('paused');
  }
}

export async function gallery(ctx) {
  const { button, page, speed } = ctx;
  await button('X+').click();
  const x = page.getByLabel('X position', { exact: true });
  await page.waitForFunction(() => document.querySelector('[aria-label="X position"]').value === '284.00');
  await button('Nozzles').click();
  await speed.press('End');
  await steps(ctx, 5);
  assert.ok(await x.isDisabled(), 'held parts lock the axes');
  assert.equal(await page.getByLabel('Parts in strip').textContent(), '12 left');
}

export async function restored({ page, state, button }) {
  await state('paused');
  assert.equal(await page.getByLabel('N1 part').innerText(), 'R1');
  assert.equal(await page.getByLabel('N2 part').innerText(), 'R2');
  await button('Stop').click();
  await state('ready');
  assert.equal(await page.getByLabel('Parts in strip').textContent(), '14 left');
}

async function visibleCameras(page, button) {
  // Check the actual screen rectangles, including after a viewport change
  // or a reset. The camera group alone can be visible before measurement.
  for (const name of ['Expand down camera', 'Expand up camera']) {
    const inset = button(name);
    await inset.waitFor();
    const canvas = await page.locator('.world canvas').boundingBox();
    const { x, y, width, height } = await inset.boundingBox();
    assert.ok(width > 0 && height > 0 && x >= canvas.x && y >= canvas.y, name);
    assert.ok(x + width <= canvas.x + canvas.width && y + height <= canvas.y + canvas.height, name);
  }
  assert.equal(await page.getByRole('group', { name: 'Camera feeds' }).getByRole('button').count(), 2);
}

async function cameraDefaults({ page, button, primary, state, advancePast, reset }) {
  const feeds = page.getByRole('group', { name: 'Camera feeds' });
  const pip = button('PiP');
  await state('ready');
  await visibleCameras(page, button);
  assert.equal(await pip.getAttribute('aria-pressed'), 'true', 'desktop opens with both feeds');
  // Change width before any explicit preference has been set.
  const desktop = page.viewportSize();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await feeds.waitFor({ state: 'detached' });
    assert.equal(await pip.getAttribute('aria-pressed'), 'false');
    await primary.click();
    await state('running');
    await advancePast(0);
    assert.equal(await feeds.count(), 0, 'starting a job leaves the phone canvas clear');
    await primary.click();
    await state('paused');
    await pip.click();
    await visibleCameras(page, button);
  } finally {
    await page.setViewportSize(desktop);
  }
  await reset(/^Reset machine/);
  await state('ready');
}

async function adjustFeed(page, button, feeds) {
  const inset = button('Expand down camera');
  async function drag(target, dx, dy) {
    await target.hover();
    const { x, y, width, height } = await target.boundingBox();
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + dx, y + height / 2 + dy, { steps: 6 });
    await page.mouse.up();
    assert.ok(await inset.isVisible(), 'dragging must not expand the camera');
    await inset.hover({ trial: true });
    return inset.boundingBox();
  }
  const start = await inset.boundingBox();
  const moved = await drag(inset, 96, -90);
  assert.ok(moved.x > start.x + 60 && moved.y < start.y - 60, 'the feed follows the pointer');
  const resized = await drag(inset.locator('.pnp-resize.se'), -54, -36);
  assert.ok(resized.width < moved.width - 25 && resized.height < moved.height - 15, 'corner resizes the feed');
  await button('PiP').click();
  await feeds.waitFor({ state: 'detached' });
  await button('PiP').click();
  await inset.hover();
  const restored = await inset.boundingBox();
  for (const key of ['x', 'y', 'width', 'height']) {
    assert.ok(Math.abs(restored[key] - resized[key]) <= 2, 'PiP must retain ' + key);
  }
  await inset.locator('.pnp-resize.se').dblclick();
  await inset.hover();
  assert.deepEqual(await inset.boundingBox(), start, 'resetting a corner leaves the feed open');
}

async function inspectPulse({ page, button, state, speed, progress, advancePast }) {
  await button('Pulse 12').click();
  await page.getByLabel('ic inventory').waitFor();
  await speed.press('End');
  await button('Work').click();
  await steps({ button, state, progress, advancePast }, 1);
  const feeds = page.getByRole('group', { name: 'Camera feeds' });
  await visibleCameras(page, button);
  await adjustFeed(page, button, feeds);
  await button('Expand down camera').click();
  await button('4×').click();
  const start = await progress();
  await button('Next fiducial').click();
  await advancePast(start);
  await state('paused');
  assert.equal(await page.getByLabel('Camera target').textContent(), 'X 136.00 · Y 226.00');
  await button('Back').click();
  await feeds.waitFor();
  assert.equal(await button('Work').getAttribute('aria-pressed'), 'true');
  await button('Expand up camera').click();
  assert.equal(await button('2×').getAttribute('aria-pressed'), 'true', 'lenses zoom independently');
  await button('Back').click();
  await button('Feeders').click();
  for (const [view, mm, count] of [['Pick window', 8, 41], ['Reels', 4, 40]]) {
    await button(view).click();
    const before = await progress();
    await button('Next pick').click();
    await advancePast(before);
    await state('paused');
    assert.equal(await page.getByLabel('Feed travel').textContent(), mm + '.0 / ' + mm + ' mm');
    assert.equal(await page.getByLabel('Parts in feeders').textContent(), count + ' left');
    assert.equal(await button(view).getAttribute('aria-pressed'), 'true');
  }
  await button('Up camera').click();
  const target = page.getByLabel('Camera target');
  for (const [part, zoom] of [['N1 · U1 · 90°', '2×'], ['N2 · C1 · -90°', '4×']]) {
    const before = await progress();
    await button('Next alignment').click();
    await advancePast(before);
    await state('paused');
    assert.equal(await target.textContent(), part);
    assert.ok(await button('Practice').isDisabled());
    await button(zoom).click();
    await page.locator('.pnp-scope svg rect').waitFor();
  }
  assert.equal(await page.getByLabel('ic inventory').textContent(), '1/2');
  assert.equal(await page.getByLabel('capacitor inventory').textContent(), '5/6');
  await button('PCB').click();
  await target.waitFor({ state: 'detached' });
}

export async function operation(ctx) {
  const { page, primary, state, advancePast, button, speed, checkFrozen, reset } = ctx;
  await cameraDefaults(ctx);
  const sound = button('Machine sound');
  await sound.click();
  await page.getByRole('button', { name: 'Machine sound', pressed: true }).waitFor();
  await primary.click();
  await state('running');
  await advancePast(0);
  await page.keyboard.press('Space');
  await button('Resume simulation').waitFor();
  assert.ok(await primary.isDisabled());
  await checkFrozen('Space');
  await button('Resume simulation').click();
  await state('running');
  await primary.click();
  await state('paused');
  await checkFrozen('Job pause');
  await speed.press('End');
  await primary.click();
  await state('complete');
  const count = () => page.locator('[data-part="placed"]').count();
  assert.equal(await count(), 14);
  assert.equal(await page.getByLabel('Parts in strip').textContent(), '0 left');
  await reset(/^Reset machine/);
  await state('complete');
  assert.equal(await count(), 14);
  await reset(/^Reset material/);
  await state('ready');
  assert.equal(await count(), 0);
  await button('Undo').click();
  await state('complete');
  await button('Undo').click();
  await state('ready');
  assert.equal(await count(), 0);
  assert.ok(await button('Undo').isDisabled());
  await inspectPulse(ctx);
  await primary.click();
  await state('complete');
  assert.equal(await count(), 42);
  assert.equal(await page.getByLabel('Parts in feeders').textContent(), '0 left');
  await button('Run LED test').click();
  await page.locator('[data-lit]').first().waitFor();
  await button('Stop test').click();
  await button('Run LED test').waitFor();
  assert.equal(await page.locator('[data-lit]').count(), 0);
  await button('Practice').click();
  await state('ready');
  assert.equal(await count(), 0);
  await button('Pulse 12').click();
  await state('complete');
  assert.equal(await count(), 42);
}

export async function files({ page, button, state, speed }) {
  await state('ready');
  await button('PiP').click();
  const [example] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('link', { name: /Example CSV/ }).click(),
  ]);
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), button('Upload CSV or ZIP').click()]);
  await picker.setFiles({
    name: example.suggestedFilename(), mimeType: 'text/csv', buffer: await readFile(await example.path()),
  });
  // C1 and C2 both use 0805 tape, but their values require separate reels.
  const feeder = ref => page.getByLabel('Feeder for ' + ref, { exact: true });
  await feeder('U1').waitFor();
  assert.equal(await feeder('U1').locator('option').count(), 1, 'SOIC-8 requires slot 21');
  assert.equal(await feeder('C2').locator('option').count(), 7, '8 mm tape excludes slot 21');
  assert.equal(await feeder('C1').inputValue(), 'capacitor');
  assert.equal(await feeder('C2').inputValue(), 'r1m');
  await feeder('C2').selectOption('r680k');
  assert.equal(await feeder('R4').inputValue(), 'r1m', 'choosing an occupied slot swaps reels');
  await button('Load board').click();
  await button('Register board').click();
  await button('Mount board').click();

  // Independent marker offsets in mm for the default mount (+1.2, −0.8, 1°).
  // The shorter dimension of the down camera spans 16.2 mm at 2×.
  const target = page.locator('.pnp-aim');
  await target.waitFor();
  for (const [action, dx, dy] of [['Record F1', 1.75, -1.48], ['Record F2', 1.74, -.11], ['Check F3', .66, -1.49]]) {
    const { width, height } = await target.boundingBox();
    const scale = Math.min(width, height) / 16.2;
    await target.click({ position: { x: width / 2 + dx * scale, y: height / 2 - dy * scale } });
    await button(action).click();
  }
  await button('Apply registration').click();
  await button('Edit feeder assignments').click();
  assert.equal(await feeder('C2').inputValue(), 'r680k');
  await feeder('C2').focus();
  await button('Slot 23 · 10k').click();
  assert.equal(await feeder('C2').inputValue(), 'r1m');
  assert.equal(await feeder('R4').inputValue(), 'r680k');
  await button('Save assignments').click();
  await button('Pickup variation').click();
  await speed.press('End');
  await page.locator('.pnp-reels summary').click();
  await page.getByLabel('Feeder slot', { exact: true }).selectOption('ic');
  await page.getByLabel('Next pick', { exact: true }).selectOption('empty');
  await button('Pick window').click();
  await button('Next pick').click();
  await page.getByRole('alert').filter({ hasText: 'Empty pocket · Slot 21 · U1' }).waitFor();
  const stock = page.getByLabel('Parts in feeders');
  assert.equal(await stock.textContent(), '12 left', 'empty pocket does not consume U1');
  await button('Advance tape').click();
  await button('Resume').waitFor();
  assert.equal(await page.getByLabel('N1 part').innerText(), 'U1');
  assert.equal(await stock.textContent(), '11 left');
  await button('Up camera').click();
  await button('Next alignment').click();
  await page.locator('.pnp-alignment').filter({ hasText: 'Aligned' }).waitFor();
  assert.match(await page.getByLabel('Pickup alignment').textContent(), /Correction/);
  await button('Resume').click();
  await state('complete');
  assert.equal(await page.locator('[data-part="placed"]').count(), 12);
  assert.equal(await stock.textContent(), '0 left');
  await button('View feeder assignments').click();
  assert.ok(await feeder('C2').isDisabled());
  await button('Done').click();

  await button('Inspect board').click();
  await button('Practice defects').click();
  await button('Rework U1').click();
  await page.getByLabel('Inspection result').filter({ hasText: 'Reworked · Pass' }).waitFor();
  await button('Finish').click();
  assert.equal(await stock.textContent(), '0 left', 'practice repairs leave the assembly intact');

  await button('Pulse 12').click();
  const [project] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('link', { name: /Download KiCad ZIP/ }).click(),
  ]);
  assert.equal(project.suggestedFilename(), 'pulse-12.zip');
  const bytes = await readFile(await project.path());
  const files = unzipSync(bytes);
  for (const name of ['pulse-12.kicad_pro', 'pulse-12.kicad_sch', 'pulse-12.kicad_pcb', 'pulse-12-top.csv', 'BOM.csv']) {
    const source = await readFile(new URL('../hardware/pulse-12/' + name, import.meta.url));
    assert.deepEqual(Buffer.from(files['pulse-12/' + name]), source);
  }

  // Round-trip the actual project, including plots and a separate BOM.
  await page.getByLabel('Placement CSV or board ZIP').setInputFiles({
    name: project.suggestedFilename(), mimeType: 'application/zip', buffer: bytes,
  });
  await page.locator('.pnp-layers').filter({ hasText: '26 drills' }).waitFor();
  await button('Load board').click();
  assert.equal(await stock.textContent(), '42 left');
  await button('Teach feeder').click();
  await page.getByLabel('Reel to mount').selectOption('ic');
  for (const step of ['Mount reel', 'Thread tape', 'Advance to pocket', 'Teach pickup']) await button(step).click();
  const aim = page.locator('.pnp-teach-target');
  const { width, height } = await aim.boundingBox();
  // U1 is 1.75 mm tall on the 20 mm tape plane. The lens is 32.25 mm above it.
  const scale = Math.min(width, height) / (32.25 * .9 / 2);
  await aim.click({ position: { x: width / 2 + 1.15 * scale, y: height / 2 + .7 * scale } });
  for (const step of ['Test pick', 'Return part', 'Save pickup']) await button(step).click();
  await page.getByText('1 taught', { exact: true }).waitFor();
  assert.equal(await stock.textContent(), '42 left', 'test pick returned U1 to the tape');
}

export async function firefox(ctx) {
  await cameraDefaults(ctx);
  await ctx.speed.press('End');
  await steps(ctx, 8);
  assert.equal(await ctx.page.getByLabel('N2 part').innerText(), 'R2');
  assert.equal(await ctx.page.locator('[data-part="placed"]').count(), 1);
  await ctx.button('Stop').click();
  await ctx.state('ready');
  assert.equal(await ctx.page.getByLabel('Parts in strip').textContent(), '13 left');
  await inspectPulse(ctx);
}
