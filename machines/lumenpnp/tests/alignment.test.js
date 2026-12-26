import assert from 'node:assert/strict';
import test from 'node:test';
import spec from '../simulation/definition.js';
import { camera, nozzles } from '../simulation/layout.js';
import { centredPart } from '../simulation/vision.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b);

test('Vision centres each offset part over the lens and its registered pad before release', () => {
  const model = new spec.Model(spec);
  model.selectBoard('pulse');
  const mount = { x: 1.3, y: -.8, angle: 1.4 };
  assert.ok(model.setRegistration({ mount, correction: mount }));
  model.setVariation(true);
  const setup = model.snapshot();
  const taught = { x: -.07, y: .03 };
  setup.setups.pulse.pickups.ic = taught;
  model.restore(setup);

  let centred = 0, deposited = 0;
  for (const move of model.job.moves) {
    const { from, to, active, alignment } = move;
    const aligned = alignment?.phase === 'Aligned';
    if (!aligned && to.placed === from.placed) continue;
    const index = from.held[active], part = model.board.placements[index];
    const error = model.pickupError(index);
    const offsetX = error.x - (part.type === 'ic' ? taught.x : 0);
    const offsetY = error.y - (part.type === 'ic' ? taught.y : 0);
    // Measure the part in the world frame just before vacuum release.
    const yaw = from.angles[active] * Math.PI / 180;
    const x = from.x + nozzles[active].x + offsetX * Math.cos(yaw) - offsetY * Math.sin(yaw);
    const y = from.y + nozzles[active].y + offsetX * Math.sin(yaw) + offsetY * Math.cos(yaw);
    near(x, aligned ? camera.x : part.x);
    near(y, aligned ? camera.y : part.y);
    near(from.angles[active] + error.angle, part.angle);
    assert.notEqual(error.angle, 0);
    if (aligned) centred++;
    else deposited++;
  }
  assert.deepEqual([centred, deposited], [42, 42]);
});

test('Next alignment measures at 1× and restores the same correction halfway through the turn', () => {
  const model = new spec.Model(spec);
  model.setVariation(true);
  model.timeScale = 20;
  model.nextAlignment();
  model.advance(model.inspectFrom / 20 + .1);
  const first = centredPart(model);
  assert.equal(first.alignment.phase, 'Measure');
  assert.deepEqual(first.alignment.measured, model.pickupError(0));
  model.advance(.48);
  assert.equal(centredPart(model).alignment.phase, 'Rotate');
  const copy = new spec.Model(spec);
  copy.restore(JSON.parse(JSON.stringify(model.snapshot())));
  assert.deepEqual(centredPart(copy), centredPart(model));
  copy.setVariation(false);
  assert.ok(copy.variation, 'a held part cannot change its pickup pose');
  copy.nextAlignment();
  copy.advance(1);
  const final = centredPart(copy);
  assert.equal(final.alignment.phase, 'Aligned');
  near(final.angle, final.part.angle);
  assert.ok(!copy.running);
  assert.equal(final.tip, 0);
  copy.nextAlignment();
  copy.advance(100);
  assert.equal(centredPart(copy).tip, 1);
  copy.reset();
  assert.equal(copy.variation, false);
});
