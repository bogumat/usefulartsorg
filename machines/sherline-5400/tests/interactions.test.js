import test from 'node:test';
import assert from 'node:assert/strict';
import { interactionFor, pausedInspection } from '../../../engine/interactions/interactions.js';
import spec from '../simulation/definition.js';

test('Sherline · CNC screen opens the controller before forwarding local pixels', () => {
  const taps = [], views = [], upload = () => {};
  const component = { mounted: true, page: null, tap: (...args) => taps.push(args) };
  const action = { machine: { spec }, component, kind: 'cncScreen' };
  const handler = interactionFor(action);
  const pixel = handler.pick(action, { uv: { x: .5, y: .25 } });
  const context = { view: name => views.push(name), current: 'Machine', actions: { upload } };
  assert.deepEqual(pausedInspection(pixel), { view: 'Controller' });
  assert.deepEqual(taps, []);
  handler.activate(pixel, context);
  assert.deepEqual(views, ['Controller']);
  assert.deepEqual(taps, [[0, 0, upload]]);
  handler.activate(pixel, { ...context, current: 'Controller' });
  assert.deepEqual(taps.at(-1), [102, 81, upload]);
});

test('Sherline · stock drag requires loose clamps and starts at the setup offset', () => {
  const machine = { spec, setup: { x: 5, z: -10 }, moveStock(x, z) { this.setup = { x, z }; } };
  const action = { kind: 'block', machine }, handler = interactionFor(action);
  assert.ok(handler.blocked(action));
  machine.canPosition = true;
  assert.equal(handler.blocked(action), false);
  handler.drag(action, { planeDrag: ([x, z], apply) => (dx, dz) => apply(x + dx, z + dz) })(7, 20);
  assert.deepEqual(machine.setup, { x: 12, z: 10 });
});
