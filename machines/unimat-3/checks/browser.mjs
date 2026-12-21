import assert from 'node:assert/strict';
import { materialJob } from '../../../tools/validation/workshop.mjs';

export const sections = ['Axes', 'Tool', 'Material', 'Setup', 'Output'];

export async function gallery({ page, button }) {
  const cabinet = button('Cabinet');
  const enclosure = page.getByRole('group', { name: 'Enclosure' });
  await enclosure.waitFor();
  assert.equal(await cabinet.getAttribute('aria-pressed'), 'true');
  for (const name of ['Gauge', 'Work', 'Tools']) {
    await button(name).click();
    await page.locator('.viewbar button[aria-pressed=true]').filter({ hasText: name }).waitFor();
    assert.equal(await cabinet.getAttribute('aria-pressed'), 'true');
    await button(name === 'Gauge' ? 'Park' : 'Fit machine').click();
    await enclosure.waitFor();
  }
  await cabinet.click();
  await enclosure.waitFor({ state: 'detached' });
  await button('Gauge').click();
  await button('Park').click();
  assert.equal(await cabinet.getAttribute('aria-pressed'), 'false');
}

export async function operation(ctx) {
  const material = ctx.page.locator('output').filter({ hasText: /[\d.]+ mm³ removed/ });
  await materialJob(ctx, { material, resetState: 'ready' });
}
