import assert from 'node:assert/strict';
import { cameras } from '../simulation/cameras.js';

const rectangle = '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="30mm" viewBox="0 0 40 30">' +
  '<rect width="40" height="30"/></svg>';
const circle = '0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n8\n0\n10\n0\n20\n0\n40\n15\n0\nENDSEC\n0\nEOF\n';
const gcode = 'G21 G90\nM4 S1000\nG1 F300\n' + 'X25\nY15\nX0\nY0\n'.repeat(5) + 'M5\nM2\n';

// Use the same real release and pickup test on both browser engines.
export const firefox = ctx => exercise(ctx, false);
export const files = ctx => exercise(ctx, true);

async function exercise({ page, button, state, canvas, resetEverything, id }, testUploads) {
  const job = page.locator('.laser-path');
  const primary = page.locator('.laser-run .primary');
  const parts = button('Parts · 1');

  async function reset() {
    await resetEverything();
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
    const { x, y, width, height } = await canvas.boundingBox();
    const cx = x + width / 2, cy = y + height / 2;
    // Both the stock and the loose part advertise "Drag to move".
    const tip = page.locator('.part-tip strong').filter({ hasText: /Disc 1$/i });
    const grip = page.locator('.part-grip');
    // The Work view spans 240 mm vertically. Drop beyond
    // the 95 mm outer edge of the cork, clear of the remaining ring.
    const target = cx + height * .46;
    await page.mouse.move(cx, cy);
    await tip.waitFor();
    await page.mouse.down();
    try {
      await page.mouse.move(target, cy, { steps: 10 });
      await page.locator('.run-panel .undo[title="Release the held part"]:disabled').waitFor();
      // The grip marker projects the mesh's actual grabbed point, not
      // the pointer target. An obstructed disc must fail this assertion.
      await grip.waitFor();
      await page.waitForFunction(x => {
        const marker = document.querySelector('.part-grip');
        if (!marker || marker.hidden) return false;
        const box = marker.getBoundingClientRect();
        return Math.abs(box.left + box.width / 2 - x) < 3;
      }, target);
    } finally {
      await page.mouse.up();
    }
    await page.locator('.run-panel .undo:enabled').waitFor();
    assert.equal(await page.locator('.part-actions').count(), 0, 'dragging must not open inspection');
    // Undo unlocks on release while the disc is still falling.
    const settled = await page.waitForFunction(id => {
      const saved = JSON.parse(sessionStorage.getItem('usefularts:shop:v1:' + id));
      const disc = saved?.snapshot?.parts[0];
      return disc?.position[0] > 95 && disc.velocity.every(v => v === 0)
        && Object.values(disc.spin).every(v => v === 0) && disc.position;
    }, id);
    // The disc can slide past the edge of Work. Project its settled centre
    // into the wider Bench view to pick it up again.
    const position = await settled.jsonValue();
    await settled.dispose();
    await button('Bench').click();
    await page.getByRole('button', { name: 'Bench', pressed: true }).waitFor();
    await page.locator('.part-tip').waitFor({ state: 'hidden' });
    const { angles, target: centre, frame } = cameras.views.Bench;
    const [az, el] = angles.map(degrees => degrees * Math.PI / 180);
    const [dx, dy, dz] = position.map((value, i) => value - centre[i]);
    const scale = Math.min(width / frame[0], height / frame[1]);
    const depth = dx * Math.sin(az) + dz * Math.cos(az);
    const pickupX = cx + scale * (dx * Math.cos(az) - dz * Math.sin(az));
    const pickupY = cy + scale * (depth * Math.sin(el) - dy * Math.cos(el));
    await page.mouse.move(pickupX, pickupY);
    await tip.waitFor();
    await page.mouse.down();
    try {
      await page.mouse.move(pickupX - 45, pickupY, { steps: 5 });
      await grip.waitFor();
    } finally {
      await page.mouse.up();
    }
    await page.locator('.run-panel .undo:enabled').waitFor();
    assert.equal(await page.locator('.physics-note').count(), 0, 'full physics must start');
  }

  await cut();
  assert.match(await inspect(), /Disc/i);
  await dragDisc();
  console.log('Verified automatic disc release, inspection and dragging');

  if (!testUploads) return;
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
