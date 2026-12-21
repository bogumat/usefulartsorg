import assert from 'node:assert/strict';
import { materialJob } from '../../../tools/validation/workshop.mjs';

export const sections = ['Axes', 'Tool', 'Material', 'Job', 'Output'];

export async function ready({ page }) {
  await page.locator('.printer-job .section-toggle[title*="Spiral vase"]').waitFor();
}

export async function gallery({ page, button }) {
  await button('Rear').click();
  await button('Switch off').click();
  await page.locator('.machine-state[data-state=off]').waitFor();
  await button('Switch on').click();
  await button('Toolhead').click();
  await button('Remove cover').click();
  await page.locator('.machine-state[data-state=blocked]').waitFor();
  await button('Refit cover').click();
  await page.locator('.machine-state[data-state=ready]').waitFor();
  await button('Display').click();
  await page.locator('button[aria-pressed=true]').filter({ hasText: 'Display' }).first().waitFor();
}

export async function operation(ctx) {
  await ctx.speed.fill('6'); // Allow time for interaction after heating and priming.
  await ctx.run.locator('#time-scale[aria-valuetext="60×"]').waitFor();
  await materialJob(ctx, { material: ctx.button('Flex plate'), pauseAt: .02, resetState: 'paused' });
}

export async function afterReset({ progress }) {
  assert.equal(await progress(), 0);
}
