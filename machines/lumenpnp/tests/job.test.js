import assert from 'node:assert/strict';
import test from 'node:test';
import { SimulationClock } from '../../../engine/simulation/clock.js';
import spec from '../simulation/definition.js';
import { boards } from '../simulation/boards.js';
import { importJob, importRows, parsePlacements } from '../simulation/import.js';
import { centredPart } from '../simulation/vision.js';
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

test('The completed Pulse board previews two independent timers at 1× and respects workshop pause', () => {
  const model = machine(), clock = new SimulationClock(model);
  const leds = () => Array.from({ length: 12 }, (_, i) => i + 1).filter(n => model.lit('LED' + n));
  model.selectBoard('pulse');
  model.toggleTest();
  assert.ok(!model.testing && !model.busy);
  clock.speed = 20;
  model.toggle();
  model.advance(100);
  const complete = model.snapshot();
  model.toggleTest();
  assert.ok(model.busy && model.testing && !model.running);
  assert.equal(leds().length, 12);
  for (const t of [0, 250, 500]) clock.tick(t);
  assert.deepEqual(leds(), [2, 3, 4, 8, 9, 10]);
  clock.pause();
  clock.tick(2000);
  clock.resume();
  clock.tick(2500);
  assert.deepEqual(leds(), [2, 3, 4, 8, 9, 10]);
  clock.tick(2750);
  assert.deepEqual(leds(), []);
  clock.tick(3000);
  assert.deepEqual(leds(), [1, 5, 6, 7, 11, 12]);
  assert.deepEqual(model.snapshot(), complete);
  model.selectBoard('practice');
  assert.ok(!model.testing && !model.busy);
  model.selectBoard('pulse');
  model.toggleTest();
  model.reset();
  assert.ok(model.complete && !model.testing);
  model.toggleTest();
  assert.ok(model.undo() && !model.testing && !model.placed);
});

test('PiP starts off and follows the operator’s choice during playback', () => {
  const model = machine();
  assert.equal(model.showFeeds, false);
  spec.capabilities.configuration.toggle(model);
  for (const point of fiducials) {
    assert.ok(model.canLocate && model.nextFiducial());
    assert.ok(model.showFeeds && !model.canLocate);
    model.advance(100);
    at(model, point);
    assert.ok(model.showFeeds && !model.running);
  }
  assert.ok(!model.canLocate && !model.nextFiducial());
  const paused = model.snapshot();
  model.downZoom = 4;
  model.showFeeds = false;
  assert.deepEqual(model.snapshot(), paused);
  step(model);
  assert.ok(!model.showFeeds);
  model.reset();
  assert.equal(model.downZoom, 1);
  assert.ok(!model.showFeeds);
  model.toggle();
  assert.ok(!model.showFeeds);
  model.advance(100);
  assert.ok(model.complete && !model.showFeeds);
});

test('Reset restores the default jog increment and hides both insets', () => {
  const model = machine();
  model.jogSize = .1;
  model.showFeeds = true;
  model.reset();
  assert.equal(model.jogSize, 10);
  assert.ok(!model.showFeeds);
});

test('Each camera corner resizes around its opposite corner and the layout survives a narrow view', () => {
  const model = machine();
  const { insets } = model;
  const down = (w = 1000, h = 700) => insets.rect('down', w, h);
  const original = down();
  const other = insets.rect('up', 1000, 700);
  for (const corner of ['nw', 'ne', 'sw', 'se']) {
    insets.reset('down');
    insets.change('down', 1000, 700, original, 300, -200);
    const { x, y, w, h } = down();
    const dx = corner.endsWith('w') ? -60 : 60;
    const dy = corner.startsWith('n') ? -40 : 40;
    insets.change('down', 1000, 700, down(), dx, dy, corner);
    assert.deepEqual(down(), {
      x: x + Math.min(dx, 0), y: y + Math.min(dy, 0), w: w + 60, h: h + 40,
    });
    assert.deepEqual(insets.rect('up', 1000, 700), other);
  }
  const adjusted = down();
  for (const [width, height] of [[320, 70], [390, 203], [720, 432], [1530, 890]]) {
    const { x, y, w, h } = down(width, height);
    assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height);
    assert.ok(Math.abs(h - w / 1.5) <= .5);
  }
  assert.deepEqual(down(), adjusted);
  insets.change('down', 1000, 700, adjusted, 2000, -2000);
  assert.equal(down().x + down().w, 1000 - original.x);
  assert.equal(down().y, original.x);
  model.reset();
  assert.deepEqual(model.insets.rect('down', 1000, 700), original);
});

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
        const powered = id === 'pulse';
        assert.equal(pockets[i].x, lane.x + (powered ? .5 : 0));
        const first = feeds.get(lane.type) ?? { y: pockets[i].y, travel: 0 };
        assert.equal(pockets[i].y, first.y - (powered ? 0 : first.travel));
        if (powered) assert.equal(pockets[i].offset, first.travel);
        assert.equal(model.feedDistance(lane.type), powered ? first.travel : 0);
        first.travel += lane.pitch;
        feeds.set(lane.type, first);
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

test('Pulse indexes only the picked lane after lift, including consecutive diode picks and last pockets', () => {
  const model = machine();
  model.selectBoard('pulse');
  const { placements, lanes, pockets } = model.board;
  const travel = new Map(lanes.map(l => [l.type, 0]));
  for (const [i, { type }] of placements.entries()) {
    assert.ok(model.canPick && model.nextPick());
    assert.ok(!model.canPick && !model.nextPick());
    model.advance(model.until - model.elapsed - .66); // halfway through the lift
    assert.equal(model.pickIndex, i);
    assert.equal(model.held[model.active], i);
    assert.notEqual(model.z, travelZ);
    assert.equal(model.feeding, null);
    assert.equal(model.feedDistance(type), travel.get(type));
    model.advance(.11 + .55 / 4);
    assert.equal(model.feeding, type);
    assert.equal(model.z, travelZ);
    at(model, pockets[i], model.active);
    const { pitch } = lanes.find(l => l.type === type);
    for (const [lane, offset] of travel) {
      const expected = offset + (lane === type ? .15625 * pitch : 0);
      assert.ok(Math.abs(model.feedDistance(lane) - expected) < 1e-8);
    }
    model.advance(100);
    assert.ok(model.locked && !model.busy);
    assert.equal(model.action, 'pick');
    assert.equal(model.pickIndex, i);
    assert.equal(model.feeding, null);
    travel.set(type, travel.get(type) + pitch);
    assert.equal(model.feedDistance(type), travel.get(type));
  }
  assert.ok(!model.canPick && !model.nextPick());
  model.toggle();
  model.advance(100);
  assert.ok(model.complete && model.selectBoard('practice'));
  assert.equal(model.pickIndex, placements.length - 1);
  step(model);
  for (const [type, distance] of travel) assert.equal(model.feedDistance(type), distance);
});

test('Next pick leaves time-lapse at descent and follows each approaching nozzle', () => {
  const model = machine();
  model.selectBoard('pulse');
  model.timeScale = 20;
  assert.equal(model.pickIndex, 0);
  model.nextPick();
  const arrival = model.until - (.22 + .1 + .22 + .55);
  model.advance(arrival / 20 + .11);
  assert.ok(Math.abs(model.elapsed - arrival - .11) < 1e-8);
  assert.ok(model.z < travelZ && model.held[0] === null);
  model.advance(.11 + .1 + .22 + .275);
  assert.equal(model.feeding, 'ic');
  assert.ok(Math.abs(model.feedDistance('ic') - 4) < 1e-8);
  model.advance(100);
  assert.ok(!model.running && model.timeScale === 20);
  assert.equal(model.pickIndex, 0);
  model.step();
  model.advance(.001);
  assert.equal(model.pickIndex, 1);
  assert.equal(model.held[1], null);
  model.advance(.1); // ordinary Step stays at 20× through the whole pickup
  assert.ok(!model.running && model.feedDistance('capacitor') === 4);
  step(model);
  assert.equal(model.pickIndex, 1);
  model.nextPick();
  model.advance(100);
  assert.equal(model.pickIndex, 2);
  model.toggle();
  model.advance(.1);
  assert.equal(model.feedDistance('capacitor'), 8);
  model.endJob();
  assert.equal(model.pickIndex, model.placed);
  model.resetMaterial();
  assert.equal(model.pickIndex, 0);
});

test('A paused feed resumes at the same fraction, Stop and Undo rewind the correct tapes', () => {
  const model = machine();
  model.selectBoard('pulse');
  model.nextPick();
  model.advance(model.until - .275);
  model.stop();
  const saved = model.snapshot();
  const copy = machine();
  copy.restore(JSON.parse(JSON.stringify(saved)));
  assert.ok(copy.locked && !copy.busy);
  assert.equal(copy.feeding, 'ic');
  assert.ok(Math.abs(copy.feedDistance('ic') - 4) < 1e-8);
  assert.equal(copy.feedDistance('ic'), model.feedDistance('ic'));
  model.endJob();
  assert.equal(model.feedDistance('ic'), 0);
  copy.nextPick();
  copy.advance(100);
  assert.equal(copy.feedDistance('ic'), 8);
  assert.equal(copy.feedDistance('capacitor'), 0);
  for (let i = 0; i < 4; i++) step(copy); // C1 pick, two alignments, U1 placement
  assert.equal(copy.feedDistance('capacitor'), 4);
  copy.endJob();
  assert.equal(copy.feedDistance('ic'), 8);
  assert.equal(copy.feedDistance('capacitor'), 0);
  copy.timeScale = 20;
  copy.toggle();
  copy.advance(100);
  assert.ok(copy.complete);
  assert.equal(copy.feedDistance('ic'), 16);
  assert.equal(copy.feedDistance('capacitor'), 24);
  copy.resetMaterial();
  assert.equal(copy.feedDistance('ic'), 0);
  assert.ok(copy.undo());
  assert.equal(copy.feedDistance('ic'), 16);
  assert.ok(copy.undo());
  assert.equal(copy.feedDistance('ic'), 8);
  assert.equal(copy.feedDistance('capacitor'), 0);
});

test('An empty pocket resumes mid-advance, and Undo restores skipped tape as well as placements', () => {
  const model = machine();
  model.selectBoard('pulse');
  model.setupReel('ic', 'ic', 'empty');
  model.timeScale = 20;
  model.toggle();
  model.advance(100);
  assert.equal(model.fault.reason, 'empty');
  assert.deepEqual(model.held, [null, null]);
  assert.equal(model.feedDistance('ic'), 0);
  model.recover();
  model.advance(.275);
  const copy = machine();
  copy.restore(JSON.parse(JSON.stringify(model.snapshot())));
  assert.equal(copy.feedDistance('ic'), 4);
  assert.ok(copy.locked && !copy.running);
  copy.toggle();
  copy.advance(100);
  assert.equal(copy.feedDistance('ic'), 8);
  copy.advance(100);
  assert.deepEqual(copy.held, [0, null]);
  assert.equal(copy.feedDistance('ic'), 16);
  copy.toggle();
  copy.advance(100);
  assert.ok(copy.complete);
  assert.equal(copy.feedDistance('ic'), 24);
  copy.resetMaterial();
  model.restore(JSON.parse(JSON.stringify(copy.snapshot())));
  assert.equal(model.feedDistance('ic'), 0);
  assert.ok(model.undo() && model.complete);
  assert.equal(model.feedDistance('ic'), 24);
  assert.ok(model.undo());
  assert.equal(model.feedDistance('ic'), 0);
  assert.equal(model.reels.ic.fault, 'empty');
});

test('A missed second pick keeps U1 held and a wrong reel stops before Q1 at 20×', () => {
  const model = machine();
  model.selectBoard('pulse');
  model.setupReel('capacitor', 'capacitor', 'miss');
  model.setupReel('transistor', 'diode', '');
  model.timeScale = 20;
  model.toggle();
  model.advance(100);
  assert.equal(model.fault.reason, 'miss');
  assert.deepEqual(model.held, [0, null]);
  assert.equal(model.feedDistance('capacitor'), 0);
  const saved = model.snapshot();
  assert.throws(() => model.restore({ ...saved, fault: null }), /recovery/);
  assert.throws(() => model.restore({ ...saved, elapsed: saved.elapsed + .1 }), /recovery/);
  assert.deepEqual(model.snapshot(), saved);
  assert.ok(!model.nextPick() && !model.setupReel('capacitor', 'ic', ''));
  model.recover();
  model.advance(100);
  model.advance(100);
  assert.deepEqual(model.held, [0, 1]);
  assert.equal(model.feedDistance('capacitor'), 4);
  model.toggle();
  model.advance(100);
  const copy = machine();
  copy.restore(JSON.parse(JSON.stringify(model.snapshot())));
  assert.equal(copy.fault.reason, 'wrong');
  assert.equal(copy.placed, 4);
  assert.equal(copy.feedDistance('transistor'), 0);
  copy.recover();
  copy.advance(100);
  copy.advance(100);
  assert.equal(copy.reels.transistor.loaded, 'transistor');
  assert.deepEqual(copy.held, [4, null]);
  copy.toggle();
  copy.advance(100);
  assert.ok(copy.complete);
  assert.ok(copy.undo());
  assert.equal(copy.reels.capacitor.fault, 'miss');
  assert.equal(copy.reels.transistor.loaded, 'diode');
});

test('Both nozzles reach every installed slot in a 100-placement job with 50 resistor values', () => {
  const model = machine();
  const lines = Array.from({ length: 100 }, (_, i) =>
    `R${i + 1},${Math.floor(i / 2) + 1}k,R_0603,${i % 10 * 6},${Math.floor(i / 10) * 6},0,top`);
  model.loadImport(importJob(parsePlacements(['Ref,Val,Package,PosX,PosY,Rot,Side', ...lines].join('\n'))));
  assert.equal(model.bank.lanes.length, 50);
  for (const [i, part] of model.board.placements.entries()) {
    assert.ok(model.nextPick());
    model.advance(100);
    at(model, model.bank.pockets[i], i % 2);
    assert.equal(model.held[i % 2], i);
    assert.equal(model.feedDistance(part.type), i % 2 ? 8 : 4);
  }
  const copy = machine();
  copy.restore(JSON.parse(JSON.stringify(model.snapshot())));
  copy.toggle();
  copy.advance(100);
  assert.ok(copy.complete && copy.placed === 100);
  for (const lane of copy.bank.lanes) assert.equal(copy.feedDistance(lane.type), 8);
});

test('Changing slots preserves registration, resets faults and uses the imported part dimensions', () => {
  const model = machine();
  const part = { ref: 'C1', type: 'capacitor', kind: 'capacitor', footprint: 'C_0805',
    value: '100n', x: 97, y: 257, angle: 90 };
  const job = { name: 'filter.csv', placements: [part] };
  const moved = { ...job, placements: [{ ...part, type: 'r1m' }] };
  assert.ok(!model.canRemap);
  model.loadImport(job);
  const mount = { x: 1, y: -1, angle: 1.5 };
  model.beginRegistration(mount);
  assert.ok(!model.canRemap);
  model.setRegistration({ mount, correction: mount });
  model.setupReel('capacitor', 'capacitor', 'miss');
  assert.ok(model.canRemap);
  const before = model.snapshot();
  for (const change of [{ x: 98 }, { angle: 0 }, { ref: 'C2' }, { value: '1u' }]) {
    assert.throws(() => model.remapImport({ ...job, placements: [{ ...part, ...change }] }), /layout/);
  }
  assert.deepEqual(model.snapshot(), before);
  model.remapImport(moved);
  assert.deepEqual(model.registration, { mount, correction: mount });
  assert.deepEqual(Object.keys(model.reels), ['r1m']);
  assert.equal(model.reels.r1m.fault, '');
  assert.ok(!model.setupReel('capacitor', 'capacitor', 'empty'), 'old slot is now unused');
  model.nextPick();
  model.advance(100);
  assert.ok(!model.canRemap);
  assert.throws(() => model.remapImport(job), /stop/);
  const slot = boards.pulse.lanes.find(l => l.slot === 23);
  at(model, { x: slot.x + .5, y: boards.pulse.pockets[0].y }, 0);
  const copy = machine();
  copy.restore(JSON.parse(JSON.stringify(model.snapshot())));
  assert.equal(copy.feedDistance('r1m'), 4);
  assert.equal(copy.feedDistance('capacitor'), 0);
  copy.nextAlignment();
  copy.advance(100);
  const { lane, angle } = centredPart(copy);
  assert.equal(lane.label, '100n · C 0805');
  assert.equal(lane.height, 1.25);
  assert.equal(angle, 91.5);
  copy.toggle();
  copy.advance(100);
  assert.ok(copy.complete && !copy.canRemap);
  copy.resetMaterial();
  assert.ok(!copy.placed && copy.canRemap);
  copy.remapImport(job);
  assert.ok(copy.undo() && copy.complete);
  assert.deepEqual(Object.keys(copy.reels), ['capacitor']);
  assert.equal(copy.feedDistance('capacitor'), 4);
  assert.ok(copy.undo() && copy.canRemap);
  assert.equal(copy.feedDistance('capacitor'), 0);
});

test('Stopping partway allows moving a reel while protecting placed packages and Undo', () => {
  const model = machine();
  const job = { name: 'pair.csv', placements: ['Q1', 'Q2'].map((ref, i) => ({
    ref, value: 'Switch', footprint: 'Unknown', type: 'transistor', kind: 'transistor',
    x: 94 + 6 * i, y: 257, angle: 155,
  })) };
  model.loadImport(job);
  const saved = model.snapshot();
  saved.setups.custom.pickups.transistor = { x: .1, y: 0 };
  model.restore(saved);
  model.setupReel('transistor', 'transistor', 'empty');
  model.nextPick();
  model.advance(100);
  assert.equal(model.fault.reason, 'empty');
  model.recover();
  model.advance(100);
  model.advance(100);
  model.runTo('place');
  model.advance(100);
  assert.deepEqual(model.held, [null, 1]);
  assert.ok(!model.canRemap);
  model.endJob();
  assert.ok(model.canRemap && model.placed === 1);
  assert.equal(model.feedDistance('transistor'), 8, 'the empty pocket and Q1 have passed the window');
  const stopped = model.snapshot();
  const change = update => ({ ...job, placements: job.placements.map(p => ({ ...p, ...update })) });
  assert.throws(() => model.remapImport(change({ kind: 'diode', angle: -115 })), /already placed/);
  assert.deepEqual(model.snapshot(), stopped);
  model.remapImport(change({ type: 'slot26' }));
  assert.deepEqual(model.snapshot().setups.custom.pickups, {});
  assert.equal(model.feedDistance('slot26'), 4, 'the new reel accounts for Q1 without the old gap');
  const copy = machine();
  copy.restore(JSON.parse(JSON.stringify(model.snapshot())));
  assert.equal(copy.stage, 'Ready for Q2');
  copy.toggle();
  copy.advance(100);
  assert.ok(copy.complete && copy.feedDistance('slot26') === 8);
  assert.ok(copy.undo() && copy.placed === 1);
  assert.ok(copy.undo() && copy.placed === 0);
  assert.deepEqual(copy.reels, { slot26: { loaded: 'slot26', fault: '', skipped: 0 } });
});

test('Pulse 12 can move the IC reel to the rear and reuse its front slot for capacitors', () => {
  const model = machine();
  model.selectBoard('pulse');
  assert.ok(model.canRemap);
  assert.deepEqual(model.bank.lanes.map(l => l.slot), [16, 17, 18, 19, 20, 21, 22, 23]);
  const { name, placements } = model.feederJob;
  const moved = { ic: 'slot50', capacitor: 'ic' };
  model.remapImport({ name, placements: placements.map(p => ({ ...p, type: moved[p.type] ?? p.type })) });
  assert.deepEqual(model.bank.lanes.map(l => l.slot), [16, 17, 19, 20, 21, 22, 23, 50]);
  model.nextPick();
  model.advance(100);
  at(model, { x: 30.3, y: 420 }, 0);
  assert.equal(model.feedDistance('slot50'), 8);
  const copy = machine();
  copy.restore(JSON.parse(JSON.stringify(model.snapshot())));
  assert.equal(copy.boardId, 'pulse');
  assert.deepEqual(copy.held, [0, null]);
  copy.nextAlignment();
  copy.advance(100);
  assert.equal(copy.angles[0], -90, 'the rear feeder turns the incoming IC by half a turn');
  assert.equal(centredPart(copy).angle, placements[0].angle);
  assert.equal(copy.feedDistance('ic'), 4, 'the former IC slot now advances capacitor tape');
  copy.timeScale = 20;
  copy.toggle();
  copy.advance(100);
  assert.ok(copy.complete && copy.placed === 42);
  assert.equal(copy.feedDistance('slot50'), 16);
  assert.equal(copy.feedDistance('ic'), 24);
  copy.toggleTest();
  assert.ok(copy.lit('LED1'));
  copy.resetMaterial();
  copy.remapImport(importJob(importRows(copy.feederJob), {}, name));
  assert.deepEqual(copy.feederJob.placements, placements, 'Auto-assign restores all eight defaults');
});

test('A substitute can change the nozzle angle while keeping the KiCad orientation', () => {
  const model = machine();
  const part = { ref: 'Q1', type: 'transistor', kind: 'transistor', footprint: 'Unknown',
    value: 'Switch', x: 97, y: 257, angle: 155 };
  model.loadImport({ name: 'switch.csv', placements: [part] });
  model.remapImport({ name: 'switch.csv', placements: [{ ...part, kind: 'diode', angle: -115 }] });
  assert.equal(model.board.placements[0].angle, -115);
  assert.equal(model.bank.lanes.find(l => l.slot === 19).label, 'Switch · SOD-123');
});

test('A v3 board can be registered without saving a half-measured fixture or starting a job', () => {
  const model = machine();
  model.restore({ version: 3, boardId: 'pulse', ...start, timeScale: 2, locked: false, elapsed: 0,
    materials: { practice: { placed: 14, history: [0] }, pulse: { placed: 0, history: [] } } });
  const saved = model.snapshot();
  model.downZoom = 4;
  assert.ok(model.beginRegistration({ x: 1.2, y: -.8, angle: 1 }));
  model.jog(-10, 2);
  model.toggle();
  assert.ok(!model.running && !model.nextPick() && !model.selectBoard('practice'));
  assert.deepEqual(model.snapshot(), saved);
  model.cancelRegistration();
  assert.equal(model.downZoom, 4);
  assert.deepEqual(model.snapshot(), saved);
  assert.equal(model.countFor('practice'), 14);
});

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
  const invalidReel = structuredClone(snapshot.setups);
  delete invalidReel.pulse.reels.r1m;
  for (const invalid of [
    { setups: invalidReel }, { pulseRevision: 'unknown' },
    { x: -1 }, { y: '50' }, { timeScale: 0 }, { boardId: '__proto__' }, { boardId: ['pulse'] },
    { materials: { practice } }, { materials: { ...snapshot.materials, practice: { ...practice, placed: 15 } } },
    { materials: { ...snapshot.materials, pulse: { ...pulse, history: [-1] } } },
    { materials: { ...snapshot.materials, pulse: { ...pulse, placed: 43 } } },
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
  assert.equal(model.snapshot().version, 4);
  model.endJob();
  assert.ok(model.undo());
  assert.equal(model.placed, 0);
});

test('A v2 Pulse save migrates the second driver pickup from the old strip to the powered feeder', () => {
  const model = machine();
  model.restore({ version: 2, boardId: 'pulse', ...start, timeScale: 1, locked: true,
    elapsed: 14.426462150848542, // paused immediately after U2 on the old trajectory
    materials: { practice: { placed: 14, history: [0] }, pulse: { placed: 0, history: [] } } });
  assert.equal(model.countFor('practice'), 14);
  assert.ok(model.locked && !model.busy);
  assert.equal(model.placed, 2);
  assert.deepEqual(model.held, [2, null]);
  assert.equal(model.feedDistance('ic'), 16);
  at(model, model.board.pockets[2], 0);
  step(model);
  assert.deepEqual(model.held, [2, 3]);
  assert.equal(model.feedDistance('capacitor'), 8);
});

test('A Rev B v3 job can resume with both timing resistors in hand', () => {
  const model = machine();
  model.restore({ version: 3, pulseRevision: 'B', boardId: 'pulse', ...park, timeScale: 1, locked: false, elapsed: 0,
    materials: { practice: { placed: 0, history: [] }, pulse: { placed: 40, history: [0] } } });
  for (let i = 0; i < 2; i++) {
    model.nextPick();
    model.advance(100);
  }
  const { x, y, elapsed, locked, timeScale, materials: { practice, pulse } } = model.snapshot();
  const copy = machine();
  copy.restore({ version: 3, pulseRevision: 'B', boardId: 'pulse', x, y, elapsed, locked, timeScale,
    materials: { practice, pulse } });
  assert.deepEqual(copy.held, [40, 41]);
  copy.toggle();
  copy.advance(100);
  assert.ok(copy.complete && copy.placed === 42);
});

test('A six-reel save keeps its custom job and finishes Pulse with only R13 and R14', () => {
  const model = machine();
  model.loadImport({ name: 'timer.csv', placements: [
    { ref: 'R1', value: '680k', footprint: 'R_0603', type: 'resistor', x: 97, y: 257, angle: 0 },
  ] });
  model.nextPick();
  model.advance(100);
  const saved = model.snapshot();
  saved.pulseRevision = 'A';
  delete saved.imported.placements[0].kind;
  // Older custom jobs stored even the reels that were not used on this board.
  saved.setups.custom.reels = structuredClone(saved.setups.pulse.reels);
  for (const { reels } of Object.values(saved.setups)) {
    delete reels.r680k;
    delete reels.r1m;
  }
  saved.materials.pulse = { placed: 40, history: [{ placed: 0, reels: saved.setups.pulse.reels }] };
  const copy = machine();
  copy.restore(saved);
  assert.deepEqual(copy.held, [0, null]);
  assert.deepEqual(Object.keys(copy.reels), ['resistor']);
  assert.equal(copy.imported.placements[0].kind, 'resistor');
  assert.equal(copy.feedDistance('resistor'), 4);
  copy.toggle();
  copy.advance(100);
  assert.ok(copy.complete && copy.selectBoard('pulse'));
  assert.equal(copy.placed, 40);
  assert.ok(!copy.complete);
  assert.deepEqual(copy.board.placements.slice(copy.placed).map(p => p.ref), ['R13', 'R14']);
  assert.equal(copy.feedDistance('resistor'), 48);
  copy.toggle();
  copy.advance(100);
  assert.equal(copy.placed, 42);
  for (const type of ['r680k', 'r1m']) assert.equal(copy.feedDistance(type), 4);
  assert.ok(copy.undo() && copy.placed === 40);
  assert.ok(copy.undo() && copy.placed === 0);
  for (const type of ['r680k', 'r1m']) assert.equal(copy.feedDistance(type), 0);
});

test('A six-reel Pulse save paused after recovering an empty pocket can still undo the run', () => {
  const model = machine();
  model.selectBoard('pulse');
  model.setupReel('ic', 'ic', 'empty');
  model.nextPick();
  model.advance(100);
  model.recover();
  model.advance(100);
  model.advance(100);
  const saved = model.snapshot();
  saved.pulseRevision = 'A';
  for (const reels of [saved.beforeRecovery, ...Object.values(saved.setups).map(s => s.reels)]) {
    delete reels.r680k;
    delete reels.r1m;
  }
  const copy = machine();
  copy.restore(saved);
  assert.deepEqual(copy.held, [0, null]);
  assert.equal(copy.feedDistance('ic'), 16);
  copy.endJob();
  assert.ok(copy.undo());
  assert.equal(copy.reels.ic.fault, 'empty');
  assert.equal(copy.feedDistance('ic'), 0);
  assert.equal(copy.feedDistance('r1m'), 0);
});

test('board selection, material resets and Undo preserve the other mounted board', () => {
  const model = machine();
  model.toggle();
  model.advance(100);
  assert.ok(model.complete);
  assert.equal(model.selectBoard('constructor'), false);
  assert.ok(model.selectBoard('pulse'));
  assert.equal(model.board, boards.pulse);
  assert.equal(model.board.placements.length, 42);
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
  reopened.restore(JSON.parse(JSON.stringify(reopened.snapshot())));
  assert.equal(reopened.placed, 0);
  reopened.selectBoard('pulse');
  assert.equal(reopened.progress, 1 / 42);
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
