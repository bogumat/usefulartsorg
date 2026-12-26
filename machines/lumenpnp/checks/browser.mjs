import assert from 'node:assert/strict';

export const sections = ['Job', 'Material', 'Tool', 'Axes'];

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

async function inspectPulse({ page, button, state, speed, progress, advancePast }) {
  await button('Pulse 12').click();
  await page.getByLabel('ic inventory').waitFor();
  await speed.press('End');
  await button('Work').click();
  await steps({ button, state, progress, advancePast }, 1);
  const feeds = page.getByRole('group', { name: 'Camera feeds' });
  await feeds.waitFor();
  assert.equal(await feeds.getByRole('button').count(), 2);
  await button('PiP').click();
  await feeds.waitFor({ state: 'detached' });
  await button('PiP').click();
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
  for (const [view, mm, count] of [['Pick window', 8, 39], ['Reels', 4, 38]]) {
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
  for (const [part, zoom] of [['N1 · U1 · 90°', '2×'], ['N2 · C1 · 90°', '4×']]) {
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
  assert.equal(await count(), 40);
  assert.equal(await page.getByLabel('Parts in feeders').textContent(), '0 left');
  await button('Practice').click();
  await state('ready');
  assert.equal(await count(), 0);
  await button('Pulse 12').click();
  await state('complete');
  assert.equal(await count(), 40);
}

export async function firefox(ctx) {
  await ctx.speed.press('End');
  await steps(ctx, 8);
  assert.equal(await ctx.page.getByLabel('N2 part').innerText(), 'R2');
  assert.equal(await ctx.page.locator('[data-part="placed"]').count(), 1);
  await ctx.button('Stop').click();
  await ctx.state('ready');
  assert.equal(await ctx.page.getByLabel('Parts in strip').textContent(), '13 left');
  await inspectPulse(ctx);
}
