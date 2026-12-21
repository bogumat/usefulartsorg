import assert from 'node:assert/strict';
import { materialJob } from '../../../tools/validation/workshop.mjs';

export { files, firefox } from './files.mjs';
export const sections = ['Axes', 'Tool', 'Material', 'Setup', 'Job', 'Output'];

export async function gallery({ page, button }) {
  const jog = page.getByLabel('Jog distance', {exact:true});
  await jog.fill('500');
  await jog.press('Enter');
  await page.waitForFunction(() => document.querySelector('[aria-label="Jog distance"]').value === '300');
  await button('Focus arm').click();
  await page.locator('.machine-state[data-state=blocked]').waitFor();
  await button('Fold arm').click();
  await page.locator('.machine-state[data-state=ready]').waitFor();
  await button('Head').click();
  await page.locator('button[aria-pressed=true]').filter({ hasText: 'Head' }).first().waitFor();
}

export async function operation(ctx) {
  const material = ctx.button('Take piece');
  await materialJob(ctx, { material, resetState: 'complete', afterUndo: recoverPhysics });
}

async function recoverPhysics({ page, run, button }) {
  const material = button('Take piece');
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
