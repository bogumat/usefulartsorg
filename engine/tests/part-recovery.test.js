import test from 'node:test';
import assert from 'node:assert/strict';
import { Machine } from '../mechanics/machine.js';
import { Block } from '../materials/stock.js';
import { definitions } from '../../tools/build/definitions.js';
import { Printer, releaseLift } from '../../machines/bambu-p1p/simulation/mechanics.js';
import { Laser } from '../../machines/xtool-d1/simulation/mechanics.js';
import { parsePrint } from '../processes/printing/print-gcode.js';

const identity = { x:0, y:0, z:0, w:1 };
const offline = async () => { throw new TypeError('Module unavailable'); };
function advance(model, frames = 90) {
  for (let i = 0; i < frames; i++) model.advance(1/60);
}

test('Unimat · failed load keeps gravity and dragging, retry restores full contacts without losing the part', async () => {
  const lathe = new Machine(definitions['unimat-3']);
  const { parts } = lathe;
  const load = parts.loadPhysics;
  parts.loadPhysics = offline;
  lathe.changeTool(lathe.process.tools.find(t => t.name === '1 mm parting blade'));
  lathe.move('Z', 23);
  lathe.toggle();
  lathe.advance(.4);
  lathe.move('X', 0);
  lathe.advance(1/60);
  await parts.ready;
  assert.ok(parts.failed);
  const [part] = parts.items;
  const cut = part.position[1];
  advance(lathe);
  assert.ok(part.position[1] < cut);
  assert.ok(!parts.active);
  assert.ok(parts.grab(part,[5,0,0],part.position));
  parts.moveGrip([-260,150,180]);
  advance(lathe,10);
  assert.deepEqual(part.position,[-265,150,180]);
  parts.drop(true);
  advance(lathe);
  assert.equal(part.position[1],part.stock.spec.diameter/2);
  const settled = [...part.position];
  await parts.retryPhysics();
  assert.ok(parts.failed);
  assert.deepEqual(part.position,settled);
  parts.loadPhysics = load;
  const pending = parts.retryPhysics();
  assert.equal(parts.retryPhysics(),pending);
  await pending;
  assert.ok(!parts.failed && parts.active);
  advance(lathe);
  assert.equal(parts.items[0],part);
  assert.ok(part.body);
  assert.ok(Math.abs(part.position[1] - settled[1]) < .1);
  assert.ok(parts.grab(part,[0,0,0],part.position));
  parts.moveGrip([-230,145,180]);
  advance(lathe,45);
  assert.ok(part.position[1] > 140);
  parts.drop();
  parts.remove(part);
});

for (const failures of [0,1,2]) {
  test('Sherline · a drag completed before loading survives ' + failures + ' startup failures', async () => {
    const mill = new Machine(definitions['sherline-5400']);
    const { parts } = mill;
    const load = parts.loadPhysics;
    let attempts = 0;
    parts.loadPhysics = () => ++attempts <= failures ? offline() : load();
    const block = new Block({ length:20,width:20,height:12,material:'Brass' });
    parts.create(block, [95,77.74,30], identity);
    const [part] = parts.items;
    assert.ok(parts.grab(part,[0,12,0],[95,89.74,30]));
    parts.moveGrip([210,145,130]);
    parts.drop(true);
    assert.ok(parts.grip?.finishing);
    await parts.ready;
    assert.equal(attempts, Math.min(2, failures+1));
    assert.equal(parts.failed, failures === 2);
    // Check the pickup before the dropped block can bounce or tumble.
    advance(mill,13);
    assert.ok(part.position[0] > 175 && part.position[2] > 100);
    advance(mill,180);
    assert.ok(!parts.grip && !parts.active);
    assert.ok(parts.intersectsBox(part,[0,-1,0],[800,2,800],.15));
    parts.remove(part);
  });
}

test('P1P · a flexed piece remains movable with basic physics and can be cleared, restored and moved off the plate', async () => {
  const p = new Printer(definitions['bambu-p1p']);
  p.parts.loadPhysics = offline;
  p.selectPrint(parsePrint('G90\nM83\nG1 X100 Y100 Z0.2 F6000\nG1 X125 E1 F60','example.gcode'));
  p.toggle();
  p.advance(p.remaining + 1);
  p.liftPlate(releaseLift);
  await p.parts.ready;
  advance(p);
  assert.ok(p.canClearPlate && p.occupied);
  p.clear();
  assert.equal(p.parts.items.length,0);
  assert.ok(p.undo());
  advance(p);
  const [part] = p.parts.items;
  assert.ok(!part.onSpring && p.onPlate(part));
  assert.ok(p.parts.grab(part,[0,0,0],part.position));
  p.parts.moveGrip([0,180,240]);
  advance(p,15);
  p.parts.drop(true);
  advance(p);
  assert.equal(part.position[2],240);
  assert.ok(Math.abs(part.position[1]) < .01);
  assert.ok(!p.occupied && !p.canClearPlate);
});

test('D1 · basic physics settles a stack again when the lower piece is removed', async () => {
  const laser = new Laser(definitions['xtool-d1']);
  laser.parts.loadPhysics = offline;
  function cut() {
    laser.toggle();
    laser.advance(laser.program.duration+1);
    return laser.take();
  }
  const bottom = cut();
  await laser.parts.ready;
  advance(laser);
  laser.load('cork');
  const top = cut();
  advance(laser);
  assert.equal(top.position[1], bottom.position[1]+bottom.stock.spec.height);
  laser.parts.remove(bottom);
  assert.ok(laser.parts.active);
  advance(laser);
  assert.equal(top.position[1], bottom.position[1]);
  assert.ok(!laser.parts.active);
});
