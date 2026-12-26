import assert from 'node:assert/strict';

export const sections = ['Axes', 'Tool', 'Material', 'Job'];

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
  assert.equal(await page.getByLabel('Parts in strip').innerText(), '12 left');
}

export async function restored({ page, state, button }) {
  await state('paused');
  assert.equal(await page.getByLabel('N1 part').innerText(), 'R1');
  assert.equal(await page.getByLabel('N2 part').innerText(), 'R2');
  await button('Stop').click();
  await state('ready');
  assert.equal(await page.getByLabel('Parts in strip').innerText(), '14 left');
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
  assert.equal(await page.getByLabel('Parts in strip').innerText(), '0 left');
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
}

export async function firefox(ctx) {
  await ctx.speed.press('End');
  await steps(ctx, 8);
  assert.equal(await ctx.page.getByLabel('N2 part').innerText(), 'R2');
  assert.equal(await ctx.page.locator('[data-part="placed"]').count(), 1);
  await ctx.button('Stop').click();
  await ctx.state('ready');
  assert.equal(await ctx.page.getByLabel('Parts in strip').innerText(), '13 left');
}
