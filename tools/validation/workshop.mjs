import assert from 'node:assert/strict';

export function workshop(page, id) {
  const button = name => page.getByRole('button', { name, exact: true });
  // A full toolpath can take over 30 s with software WebGL on CI.
  // Keep the normal interaction timeout for all other transitions.
  const state = name => page.locator('.machine-state[data-state="' + name + '"]').waitFor({
    timeout: name === 'complete' ? 90_000 : undefined,
  });
  const dialog = page.getByRole('dialog');
  const canvas = page.locator('.world canvas');
  const run = page.locator('.run-panel');
  const primary = run.locator('.primary');
  const speed = run.locator('#time-scale');
  const progress = () => run.locator('progress').evaluate(node => node.position);
  const advancePast = value => page.waitForFunction(previous =>
    document.querySelector('.run-panel progress')?.position > previous, value);
  async function checkFrozen(reason) {
    const held = await progress();
    // Observe more than one UI refresh. Positive waits follow the UI itself.
    await page.waitForTimeout(220);
    assert.equal(await progress(), held, reason + ' must freeze progress');
    return held;
  }
  async function reset(name) {
    await button('Reset').click();
    await dialog.getByRole('button', { name }).click();
    await dialog.waitFor({ state: 'hidden' });
  }
  async function resetEverything() {
    const oldCanvas = await canvas.elementHandle();
    await button('Reset').click();
    await dialog.getByRole('button', { name: /^Reset everything/ }).click();
    await button('Discard and reset').click();
    await page.waitForFunction(node => !node.isConnected, oldCanvas);
    await page.locator('.loading').waitFor({ state: 'detached' });
    await run.waitFor();
  }
  return { page, id, button, state, canvas, dialog, run, primary, speed,
    progress, advancePast, checkFrozen, reset, resetEverything };
}

// The four production rigs all have a timed material job, but a machine
// with a simple manual operation can use workshop() directly instead.
export async function materialJob(ctx, { material, resetState, pauseAt, afterUndo }) {
  const { page, state, button, primary, dialog, run, progress, advancePast, checkFrozen, speed, reset } = ctx;
  await state('ready');
  assert.ok(await button('Undo').isDisabled(), 'fresh material has no history');
  const sound = button('Machine sound');
  await sound.click();
  await page.locator('[aria-label="Machine sound"][aria-pressed=false]').waitFor();
  await sound.click();
  await page.locator('[aria-label="Machine sound"][aria-pressed=true]').waitFor();
  await primary.click();
  await state('running');
  await advancePast(pauseAt ?? 0);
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

  if (pauseAt != null) {
    await run.getByRole('button', { name: 'Pause', exact: true }).click();
    await state('paused');
    await button('Pause simulation').waitFor();
  } else {
    await speed.press('End');
    await state('complete');
  }
  const readMaterial = pauseAt != null ? progress : () => material.innerText();
  await material.waitFor();
  const original = await readMaterial();
  await reset(/^Reset machine/);
  await state(resetState);
  assert.equal(await readMaterial(), original, 'machine reset must preserve work');
  await reset(/^Reset material/);
  await material.waitFor({ state: 'hidden' });
  if (pauseAt != null) assert.equal(await progress(), 0, 'clearing the plate resets print progress');
  await button('Undo').click();
  await material.waitFor();
  assert.equal(await readMaterial(), original, 'undo must restore the previous workpiece');
  await afterUndo?.(ctx);
  if (pauseAt != null) {
    await state('paused');
    await primary.filter({ hasText: 'Resume' }).waitFor();
  } else {
    await button('Undo').click();
    await material.waitFor({ state: 'hidden' });
    assert.ok(await button('Undo').isDisabled(), 'the single pass should now be undone');
  }
}
