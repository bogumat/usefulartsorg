import test from 'node:test';
import assert from 'node:assert/strict';
import { interactionFor, pausedInspection } from '../../../engine/interactions/interactions.js';
import { Group, OrthographicCamera } from '../../../engine/rendering/three.js';
import spec from '../simulation/definition.js';

test('Unimat · a horizontal indicator sweep keeps its preload and only deploys on movement', () => {
  const machine = { spec, stock: {} };
  const gauge = {
    station: 5, height: 12, collar: 0,
    deploy(stock) { assert.equal(stock, machine.stock); this.active = true; },
    move(stock, x, y) { this.station = x; this.height = y; },
  };
  const action = { machine, kind: 'indicator', component: gauge };
  for (const kind of ['indicator', 'probe', 'bit']) assert.equal(pausedInspection({ machine, kind }), undefined);
  const camera = new OrthographicCamera(-.1, .1, .1, -.1);
  const drag = interactionFor(action).drag(action, { rig: { base: new Group() }, camera, width: 200, height: 200, mmPerPixel: 1 });
  assert.equal(gauge.active, undefined);
  drag(10, 2);
  assert.equal(gauge.active, true);
  assert.ok(Math.abs(gauge.station - 15) < .001);
  assert.equal(gauge.height, 12);
});
