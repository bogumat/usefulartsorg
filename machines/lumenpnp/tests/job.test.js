import assert from 'node:assert/strict';
import test from 'node:test';
import spec from '../simulation/definition.js';
import {
  boardZ, camera, fiducials, nozzles, park, partHeight, placements, pockets, start, stripZ, travelZ,
} from '../simulation/layout.js';

const machine = () => new spec.Model(spec);
function at(model, point, nozzle) {
  const offset = nozzles[nozzle] ?? { x: 0, y: 0 };
  assert.ok(Math.abs(model.x + offset.x - point.x) < 1e-6);
  assert.ok(Math.abs(model.y + offset.y - point.y) < 1e-6);
}
function step(model) {
  model.step();
  assert.ok(model.busy);
  model.advance(100);
  assert.ok(!model.busy);
  assert.equal(model.z, travelZ);
}

test('Step scans the board, then picks, aligns and places a pair one action at a time', () => {
  const model = machine();
  at(model, start);
  assert.equal(model.progress, 0);
  for (const point of fiducials) {
    step(model);
    assert.equal(model.action, 'locate');
    at(model, point);
  }
  for (const action of ['pick', 'align', 'place']) {
    for (const n of [0, 1]) {
      step(model);
      assert.equal(model.action, action);
      assert.equal(model.active, n);
      assert.ok(model.locked);
      const target = { pick: pockets[n], align: camera, place: placements[n] };
      at(model, target[action], n);
      assert.equal(model.held[n], action === 'place' ? null : n);
      assert.equal(model.angles[n], action === 'pick' ? 0 : placements[n].angle);
      assert.equal(model.placed, action === 'place' ? n + 1 : 0);
    }
    if (action === 'align') assert.deepEqual(model.held, [0, 1]);
  }
  assert.deepEqual(model.held, [null, null]);
});

test('both counterbalanced tips change vacuum at contact and lift before XY motion', () => {
  const model = machine();
  model.toggle();
  const picked = [], placed = [];
  const duration = model.remaining;
  for (let frame = 0; frame < 240 * duration && model.busy; frame++) {
    const { x, y, z, held } = model;
    model.advance(1 / 240);
    if (z !== travelZ && model.z !== travelZ) at(model, { x, y });
    for (const n of [0, 1]) {
      if (held[n] === model.held[n]) continue;
      const pick = held[n] === null;
      const i = pick ? model.held[n] : held[n];
      (pick ? picked : placed).push(i);
      at(model, pick ? pockets[i] : placements[i], n);
      const tipZ = n === 0 ? model.z : 2 * travelZ - model.z;
      // Up to one frame into the lift.
      assert.ok(Math.abs(tipZ - (pick ? stripZ : boardZ) - partHeight) < .02);
      if (!pick) assert.equal(model.angles[n], placements[i].angle);
    }
  }
  assert.deepEqual(picked, [...pockets.keys()]);
  assert.deepEqual(placed, [...placements.keys()]);
  assert.ok(model.complete && !model.locked);
  assert.equal(model.progress, 1);
  assert.equal(model.remaining, 0);
  at(model, park);
});

test('jogging is limited to the travel envelope and paused work is interlocked', () => {
  const model = machine();
  model.jog(1000, -1000);
  at(model, { x: 433, y: 0 });
  model.jog(-1000, 1000);
  at(model, { x: 0, y: 487 });
  model.toggle();
  model.advance(.2);
  model.toggle();
  const paused = model.snapshot();
  model.jog(20, -20);
  model.advance(10);
  assert.equal(model.undo(), false);
  assert.deepEqual(model.snapshot(), paused);
  model.toggle();
  model.advance(.2);
  assert.ok(model.busy && model.progress > 0);
});

test('in-flight work reopens paused with its speed, position and both held parts', () => {
  const model = machine();
  for (let i = 0; i < fiducials.length + 2; i++) step(model);
  model.timeScale = spec.capabilities.speeds.at(-1);
  model.toggle();
  const remaining = model.remaining;
  model.advance(.25 / model.timeScale);
  assert.equal(model.remaining, remaining - .25);
  model.stop();
  assert.ok(!model.busy && model.locked);
  const reopened = machine();
  reopened.restore(JSON.parse(JSON.stringify(model.snapshot())));
  assert.ok(reopened.locked && !reopened.busy);
  at(reopened, model);
  assert.equal(reopened.timeScale, model.timeScale);
  assert.deepEqual(reopened.held, [0, 1]);
  assert.equal(reopened.progress, model.progress);
  reopened.toggle();
  reopened.advance(100);
  assert.equal(reopened.placed, placements.length);
  assert.ok(reopened.complete);
});

test('invalid saved travel, inventory and job times cannot start a run', () => {
  const model = machine();
  const snapshot = model.snapshot();
  for (const invalid of [{ x: -1 }, { y: '50' }, { placed: placements.length + 1 },
    { history: [-1] }, { locked: true, elapsed: model.remaining + 1 }]) {
    assert.throws(() => model.restore({ ...snapshot, ...invalid }), /Invalid LumenPnP/);
    assert.equal(model.busy, false);
  }
});

test('stop recycles only held parts, a restart handles an odd batch, and Undo restores each run', () => {
  const model = machine();
  for (let i = 0; i < fiducials.length + 5; i++) step(model);
  model.resetMaterial();
  assert.equal(model.placed, 1);
  assert.deepEqual(model.held, [null, 1]);
  model.endJob();
  assert.deepEqual(model.held, [null, null]);
  assert.equal(model.placed, 1);
  model.reset();
  at(model, start);
  assert.equal(model.placed, 1);
  for (let i = 0; i < fiducials.length + 1; i++) step(model);
  assert.deepEqual(model.held, [1, null]);
  model.toggle();
  model.advance(100);
  assert.equal(model.placed, placements.length);
  model.resetMaterial();
  assert.equal(model.placed, 0);
  assert.ok(model.undo() && model.complete);
  assert.ok(model.undo());
  assert.equal(model.placed, 1);
  assert.ok(model.undo());
  assert.equal(model.placed, 0);
  assert.equal(model.canUndo, false);
});
