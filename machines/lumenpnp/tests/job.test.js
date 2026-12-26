import assert from 'node:assert/strict';
import test from 'node:test';
import spec from '../simulation/definition.js';
import { boards } from '../simulation/boards.js';
import {
  boardZ, camera, nozzles, park, start, stripZ, travelZ,
} from '../simulation/layout.js';

const { fiducials, placements, pockets } = boards.practice;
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
  assert.equal(model.boardId, 'practice');
  assert.equal(model.board, boards.practice);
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

function checkContacts(id) {
  const model = machine();
  assert.ok(model.selectBoard(id));
  const { lanes, placements, pockets } = model.board;
  const feeds = new Map();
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
      const part = placements[i];
      const lane = lanes.find(l => l.type === part.type);
      assert.equal(model.countFor(id), placed.length);
      assert.ok(model.stage.endsWith(part.ref));
      if (pick) {
        assert.equal(pockets[i].x, lane.x);
        if (feeds.has(lane.type)) assert.equal(feeds.get(lane.type) - pockets[i].y, lane.pitch);
        feeds.set(lane.type, pockets[i].y);
      }
      const tipZ = n === 0 ? model.z : 2 * travelZ - model.z;
      // Up to one frame into the lift.
      assert.ok(Math.abs(tipZ - (pick ? stripZ : boardZ) - lane.height) < .02);
      if (!pick) assert.ok(Math.abs(model.angles[n] - part.angle) < 1e-6);
    }
  }
  assert.deepEqual(picked, [...pockets.keys()]);
  assert.deepEqual(placed, [...placements.keys()]);
  assert.deepEqual(new Set(feeds.keys()), new Set(lanes.map(lane => lane.type)));
  assert.ok(model.complete && !model.locked);
  assert.equal(model.progress, 1);
  assert.equal(model.remaining, 0);
  at(model, park);
}

for (const { id, label } of Object.values(boards)) {
  test(label + ' · both tips change vacuum at package height and lift before XY motion', () => checkContacts(id));

  test(label + ' · next alignment stops each part over the up-looking camera', () => {
    const model = machine();
    model.selectBoard(id);
    for (const [i, part] of model.board.placements.entries()) {
      assert.ok(model.canAlign && model.nextAlignment());
      assert.equal(model.canAlign, false);
      assert.equal(model.nextAlignment(), false);
      model.advance(100);
      assert.ok(model.locked && !model.busy);
      assert.equal(model.action, 'align');
      assert.equal(model.active, i % 2);
      assert.equal(model.held[model.active], i);
      assert.equal(model.angles[model.active], part.angle);
      assert.ok(model.stage.endsWith(part.ref));
      at(model, camera, model.active);
    }
    assert.equal(model.canAlign, false);
    assert.equal(model.nextAlignment(), false);
    assert.equal(model.placed, model.board.placements.length - 2);
    model.toggle();
    model.advance(100);
    assert.ok(model.complete && !model.canAlign);
  });
}

test('jogging is limited to the travel envelope and paused work is interlocked', () => {
  const model = machine();
  model.jog(1000, -1000);
  at(model, { x: 433, y: 0 });
  model.jog(-1000, 1000);
  at(model, { x: 0, y: 487 });
  model.toggle();
  model.advance(.2);
  assert.equal(model.selectBoard('pulse'), false);
  model.toggle();
  const paused = model.snapshot();
  assert.equal(model.selectBoard('pulse'), false);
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
  const { practice, pulse } = snapshot.materials;
  for (const invalid of [
    { x: -1 }, { y: '50' }, { timeScale: 0 }, { boardId: '__proto__' }, { boardId: ['pulse'] },
    { materials: { practice } }, { materials: { pulse, practice: { ...practice, placed: 15 } } },
    { materials: { practice, pulse: { ...pulse, history: [-1] } } },
    { materials: { practice, pulse: { ...pulse, placed: 41 } } },
    { locked: true, elapsed: model.remaining + 1 }, { locked: false, elapsed: .01 },
  ]) {
    assert.throws(() => model.restore({ ...snapshot, ...invalid }), /Invalid LumenPnP/);
    assert.deepEqual(model.snapshot(), snapshot);
  }
});

test('a v1 practice save resumes the original trajectory and starts Pulse empty', () => {
  const model = machine();
  model.restore({ version: 1, x: 228.544, y: 306.188, placed: 1, timeScale: 5,
    elapsed: 7.9, locked: true, history: [0] });
  assert.equal(model.boardId, 'practice');
  assert.ok(model.locked && !model.running);
  at(model, { x: 194.63279571859377, y: 285.8792005305444 });
  assert.deepEqual(model.held, [1, 2]);
  assert.equal(model.placed, 1);
  assert.equal(model.countFor('pulse'), 0);
  assert.equal(model.timeScale, 5);
  assert.equal(model.snapshot().version, 2);
  model.endJob();
  assert.ok(model.undo());
  assert.equal(model.placed, 0);
});

test('board selection, material resets and Undo preserve the other mounted board', () => {
  const model = machine();
  model.toggle();
  model.advance(100);
  assert.ok(model.complete);
  assert.equal(model.selectBoard('constructor'), false);
  assert.ok(model.selectBoard('pulse'));
  assert.equal(model.board, boards.pulse);
  assert.equal(model.board.placements.length, 40);
  assert.equal(model.progress, 0);
  assert.ok(!model.complete && !model.canUndo);
  at(model, park);
  model.nextAlignment();
  model.advance(100);
  step(model); // C1 aligned
  step(model); // U1 placed
  assert.equal(model.countFor('pulse'), 1);
  assert.equal(model.countFor('practice'), 14);
  assert.deepEqual(model.held, [null, 1]);
  model.stop();
  const saved = model.snapshot();
  const reopened = machine();
  reopened.restore(JSON.parse(JSON.stringify(saved)));
  assert.equal(reopened.boardId, 'pulse');
  assert.deepEqual(reopened.held, [null, 1]);
  assert.equal(reopened.placed, 1);
  assert.equal(reopened.selectBoard('practice'), false);
  reopened.endJob();
  reopened.selectBoard('practice');
  reopened.resetMaterial();
  assert.equal(reopened.placed, 0);
  reopened.selectBoard('pulse');
  assert.equal(reopened.progress, 1 / 40);
  reopened.nextAlignment();
  reopened.advance(100);
  assert.deepEqual(reopened.held, [null, 1]);
  reopened.nextAlignment();
  reopened.advance(100);
  assert.equal(reopened.placed, 2);
  assert.deepEqual(reopened.held, [2, 3]);
  reopened.cameraZoom = 4;
  reopened.reset();
  assert.equal(reopened.cameraZoom, 2);
  assert.equal(reopened.boardId, 'pulse');
  assert.ok(reopened.undo());
  assert.equal(reopened.placed, 1);
  reopened.selectBoard('practice');
  assert.ok(reopened.undo() && reopened.complete);
  assert.equal(reopened.countFor('pulse'), 1);
  assert.ok(reopened.undo() && !reopened.canUndo);
  reopened.selectBoard('pulse');
  assert.ok(reopened.undo() && !reopened.canUndo);
  assert.equal(reopened.placed, 0);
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
