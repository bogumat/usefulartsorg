import test from 'node:test';
import assert from 'node:assert/strict';
import { Machine } from '../mechanics/machine.js';
import { sceneContacts } from '../physics/scene-contacts.js';
import { parsePrint } from '../processes/printing/print-gcode.js';
import { makeStock } from '../rendering/stock-mesh.js';
import { Group } from '../rendering/three.js';
import { checkCapabilities } from '../simulation/capabilities.js';
import { SimulationClock } from '../simulation/clock.js';
import { definitions } from '../../tools/build/definitions.js';

function machine(id) {
  const spec = definitions[id];
  return new (spec.Model ?? Machine)(spec);
}
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, actual + ' vs ' + expected);

test('laser motion waits for every hold to clear and discards suspended wall time', () => {
  const laser = machine('xtool-d1');
  const clock = new SimulationClock(laser);
  laser.toggle();
  clock.speed = 10;
  clock.tick(0);
  clock.tick(50);
  near(laser.elapsed, .5);
  near(laser.clock, .05); // The gantry program speeds up, the hardware clock stays in real time.
  const position = laser.position;
  clock.pause();
  clock.pause('dialog');
  clock.pause('hidden');
  clock.resume('dialog');
  clock.tick(1000);
  clock.resume('hidden');
  clock.tick(2000);
  assert.ok(clock.paused && laser.running);
  assert.deepEqual(laser.position, position);
  near(laser.elapsed, .5);
  clock.resume();
  assert.equal(clock.paused, false);
  clock.tick(60000);
  near(laser.elapsed, .5);
  clock.tick(60050);
  near(laser.elapsed, 1);
});

test('CNC applies playback once and preserves spindle speed, program cursor and physical pause', () => {
  const mill = machine('sherline-5400');
  const clock = new SimulationClock(mill);
  mill.setCnc(true);
  mill.changeTool(mill.process.tools[0]);
  mill.program = { name: 'line.nc', source: 'M3 S1200\nG1 X20 F60\nM30' };
  mill.runProgram();
  clock.speed = 10;
  clock.tick(0);
  const start = mill.job.elapsed;
  clock.tick(50);
  near(mill.job.elapsed - start, .5);
  const { rpm } = mill.drive, { elapsed } = mill.job;
  assert.ok(rpm > 0);
  clock.pause('dialog');
  clock.tick(1000);
  clock.resume('dialog');
  assert.equal(mill.drive.rpm, rpm);
  assert.equal(mill.job.elapsed, elapsed);
  assert.equal(mill.job.paused, false);
  clock.tick(1500);
  assert.equal(mill.job.elapsed, elapsed);
  mill.job.pause(mill);
  clock.pause();
  clock.resume();
  clock.tick(2000);
  assert.ok(mill.job.paused);
  assert.equal(mill.job.elapsed, elapsed);
  assert.equal(mill.drive.rpm, 0);
});

test('printer time-lapse applies once and holds preserve the print and heater targets', () => {
  const printer = machine('bambu-p1p');
  const clock = new SimulationClock(printer);
  printer.selectPrint(parsePrint('G90\nM83\nG1 X100 Y100 Z0.2 F6000\nG1 X125 Y125 E1 F60'));
  printer.toggle();
  printer.advance(printer.remaining - 12);
  clock.speed = 10;
  const start = printer.elapsed;
  clock.tick(0);
  clock.tick(50);
  near(printer.elapsed - start, .5);
  const { elapsed, hotend, heatbed } = printer;
  assert.ok(hotend > 0 && heatbed > 0);
  clock.pause();
  clock.tick(5000);
  assert.ok(printer.printing);
  assert.equal(printer.hotend, hotend);
  assert.equal(printer.heatbed, heatbed);
  assert.equal(printer.elapsed, elapsed);
  clock.resume();
  clock.tick(6000);
  clock.tick(6050);
  near(printer.elapsed - elapsed, .5);
});

test('accelerated manual cuts use small contact steps even after a delayed frame', t => {
  const lathe = machine('unimat-3');
  const clock = new SimulationClock(lathe);
  lathe.sampleCut();
  clock.speed = 20;
  clock.tick(0);
  near(lathe.sample.elapsed, 0);
  clock.tick(20);
  const start = lathe.sample.elapsed;
  clock.pause();
  clock.resume();
  clock.tick(500);
  near(lathe.sample.elapsed, start);
  const { mock } = t.mock.method(lathe, 'advance');
  clock.tick(1000);
  near(lathe.sample.elapsed - start, .08 * 20);
  assert.ok(mock.calls.every(({ arguments: [dt] }) => dt > 0 && dt <= 1 / 60));
  assert.ok(lathe.stock.volume > 0);
});

test('moving stock from idle updates sleeping contacts and a grip stays in real time', async t => {
  const mill = machine('sherline-5400'), { parts } = mill;
  const clock = new SimulationClock(mill);
  let now = 0;
  const tick = () => clock.tick(now += 1000 / 60);
  function settle() {
    for (let i = 0; i < 240 && mill.busy; i++) tick();
    assert.equal(mill.busy, false);
  }
  mill.setFixture(1);
  mill.moveStock(-55, 0);
  tick();
  assert.equal(mill.busy, false, 'no extra frames without loose parts');

  // Put a small offcut beside the real blank mesh on a flat surface.
  const base = new Group(), blank = makeStock(mill.stock);
  blank.update();
  blank.mesh.scale.setScalar(.001);
  base.add(blank.mesh);
  parts.createScene = () => sceneContacts(base, base, parts, () => {
    blank.mesh.position.x = mill.setup.x * .001;
    base.updateMatrixWorld(true);
  });
  const piece = new mill.process.stock({ ...mill.blank, length: 20, width: 15 });
  parts.create(piece, [0, .04, 0], { x: 0, y: 0, z: 0, w: 1 });
  await parts.ready;
  t.after(() => parts.world?.free());
  settle();
  const [part] = parts.items;
  assert.ok(part.body.isSleeping());

  for (let x = -54; x <= -38; x++) {
    mill.moveStock(x, 0);
    tick();
  }
  assert.ok(part.position[0] > 10, 'the blank pushes the offcut before the next pickup');
  settle();

  clock.speed = 20;
  const [x, y, z] = part.position;
  assert.ok(parts.grab(part, [0, 14, 0], [x, y + 14, z]));
  parts.moveGrip([x, 140, z]);
  tick();
  near(parts.grip.age, 0);
  tick();
  assert.ok(part.position[1] > y);
  assert.ok(parts.grip.age > 0 && parts.grip.age <= 1 / 60);
});

test('optional capabilities default to real time and reject unsupported speed changes', () => {
  assert.doesNotThrow(() => checkCapabilities({}));
  const clock = new SimulationClock({ spec: {} });
  assert.deepEqual(clock.speeds, [1]);
  clock.speed = 1;
  assert.throws(() => { clock.speed = 2; }, RangeError);
  assert.equal(clock.speed, 1);
  const lathe = new SimulationClock(machine('unimat-3'));
  lathe.speed = 5;
  assert.throws(() => { lathe.speed = 3; }, RangeError);
  assert.equal(lathe.speed, 5);
});

test('capability checks reject malformed time-lapse, material and configuration controls', () => {
  const check = capabilities => checkCapabilities({ asset: 'rig', capabilities });
  assert.throws(() => check({ speeds: [1, 2] }), /rig: time-lapse/);
  for (const speeds of [[], [2], [1, 1], [1, 5, 2], [1, NaN], [1, Infinity]]) {
    assert.throws(() => check({ speeds, speedField: 'playback' }), /rig: time-lapse/);
  }
  for (const material of [{ reason() {} }, { reset() {} }]) {
    assert.throws(() => check({ material }), /rig: material reset/);
  }
  for (const configuration of [{ label: 'Cabinet' }, { toggle() {} }]) {
    assert.throws(() => check({ configuration }), /rig: invalid configuration/);
  }
});
