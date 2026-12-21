import assert from 'node:assert/strict';

export const sections = __SIMULATED__ ? ['Axes', 'Material'] : ['Axes'];

export async function operation({ page, button }) {
  const gap = page.getByRole('slider', { name: 'Jaw gap' });
  await button('Close jaws').click();
  await button('Open jaws').waitFor();
  assert.equal(Number(await gap.inputValue()), __SIMULATED__ ? 24 : 0);
  await gap.press('End');
  await button('Close jaws').waitFor();
}
