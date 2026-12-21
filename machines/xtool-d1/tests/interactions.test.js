import test from 'node:test';
import assert from 'node:assert/strict';
import { interactionFor, pausedInspection } from '../../../engine/interactions/interactions.js';
import spec from '../simulation/definition.js';

test('D1 · paused inspection leaves the selected workpiece unchanged', () => {
  const component = {}, machine = Object.freeze({ spec, sheet: component, onBed: { live: true } });
  assert.equal(pausedInspection({ kind: 'workpiece', component, machine }).piece, machine.onBed);
  assert.equal(pausedInspection({ kind: 'workpiece', component: {}, machine }), undefined);
  assert.equal(pausedInspection({ kind: 'laserControl', machine }), undefined);
  assert.deepEqual(pausedInspection({ kind: 'travel', machine }), { view: 'Head' });
});

test('D1 · unlocking focus changes head drag from XY to vertical lift', () => {
  const machine = new spec.Model(spec), component = machine.axes.X;
  const action = { kind: 'travel', machine, component }, handler = interactionFor(action);
  const normal = handler.drag(action, { planeDrag: (origin, move) => move });
  normal(-20, -60);
  assert.deepEqual(machine.pointer, [-20, -60]);
  machine.toggleClamp();
  assert.equal(handler.cursor(action), 'ns-resize');
  handler.drag(action, { mmPerPixel: .25 })(20, 12);
  assert.equal(machine.settings.lift, 3);
  assert.deepEqual(machine.pointer, [-20, -60]);
});
