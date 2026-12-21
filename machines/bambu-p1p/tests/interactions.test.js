import test from 'node:test';
import assert from 'node:assert/strict';
import { actionHint, interactionFor, pausedInspection } from '../../../engine/interactions/interactions.js';
import spec from '../simulation/definition.js';

test('P1P · spool click, prompt and cursor follow the same lock as the sidebar', () => {
  const machine = new spec.Model(spec);
  const spool = { machine, kind: 'spool', component: { index: 2, label: 'Ivory' } };
  const handler = interactionFor(spool);
  assert.equal(machine.slotReason, '');
  handler.activate(spool);
  assert.equal(machine.slot, 2);
  machine.banks = new Map();
  machine.started = true;
  spool.component.index = 0;
  handler.activate(spool);
  assert.equal(machine.slot, 2);
  assert.match(machine.slotReason, /sliced file/);
  assert.equal(actionHint(spool)[1], machine.slotReason);
  assert.equal(handler.cursor(spool), 'not-allowed');
});

test('P1P · LCD picks use panel pixels and paused inspection cannot operate the printer', () => {
  const taps = [], machine = { spec, panel: { tap: (...point) => taps.push(point) } };
  const lcd = { kind: 'lcd', machine };
  const handler = interactionFor(lcd);
  const pixel = handler.pick(lcd, { uv: { x: .25, y: .75 } });
  assert.deepEqual(pausedInspection(pixel, 'Display'), { view: 'Fit' });
  assert.deepEqual(pausedInspection({ kind: 'travel', machine }), { view: 'Print view' });
  for (const kind of ['printerKey', 'plate', 'mains', 'spool']) {
    assert.equal(pausedInspection({ machine, kind }), undefined);
  }
  assert.deepEqual(taps, []);
  handler.activate(pixel, { current: 'Display' });
  assert.deepEqual(taps, [[48, 16]]);
  const component = {};
  assert.equal(pausedInspection({ machine, kind: 'purge', component }).piece, component);
});

test('P1P · the front handle passes through until a print can flex', () => {
  const machine = { spec, canFlex: false, liftPlate(dy) { this.lift = dy; }, releasePlate() { this.lift = 0; } };
  const action = { kind: 'plate', machine }, handler = interactionFor(action);
  assert.equal(handler.pick(action), null);
  machine.canFlex = true;
  assert.equal(handler.pick(action), action);
  handler.drag(action, { mmPerPixel: .5 })(0, 68);
  assert.equal(machine.lift, 34);
  handler.finish(action);
  assert.equal(machine.lift, 0);
});
