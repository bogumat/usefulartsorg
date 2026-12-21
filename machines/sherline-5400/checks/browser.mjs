import assert from 'node:assert/strict';
import { materialJob } from '../../../tools/validation/workshop.mjs';

export const sections = ['Axes', 'Tool', 'Material', 'Setup', 'Output'];

export async function gallery({ page, button }) {
  await button('CNC').click();
  await page.locator('button[aria-pressed=true]').filter({ hasText: 'CNC' }).first().waitFor();
}

export async function restored({ button }) {
  assert.equal(await button('CNC').getAttribute('aria-pressed'), 'true', 'restore setup on direct load');
}

export async function operation(ctx) {
  const { page, button, speed, dialog, primary, state, checkFrozen, advancePast, canvas } = ctx;
  await page.locator('#tool').selectOption({ label: '6 mm end mill' });
  const material = page.locator('output').filter({ hasText: /[\d.]+ mm³ removed/ });
  await materialJob(ctx, { material, resetState: 'blocked' });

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

export async function afterReset({ button }) {
  assert.equal(await button('CNC').getAttribute('aria-pressed'), 'false');
}
