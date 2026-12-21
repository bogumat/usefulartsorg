import test from 'node:test';
import assert from 'node:assert/strict';
import { definitions } from '../../tools/build/definitions.js';
import { Machine } from '../mechanics/machine.js';
import { machineStatus, programPreview, runBlock, usbBlock } from '../ui/cutting-status.js';

function mill() {
  const m = new Machine(definitions['sherline-5400']);
  m.changeTool(m.process.tools.find(t => t.name === '2 mm end mill'));
  m.setCnc(true);
  return m;
}

function blocked(m, pattern) {
  const reason = runBlock(m);
  assert.match(reason, pattern);
  assert.deepEqual(machineStatus(m), { state: 'blocked', message: reason });
}

for (const id of ['sherline-5400', 'unimat-3']) {
  test(id + ' · the sample controls reflect workholding, motion and undoable cuts', () => {
    const m = new Machine(definitions[id]);
    assert.equal(m.canUndo, false);
    if (id === 'sherline-5400') {
      blocked(m, /cutter/);
      m.changeTool(m.process.tools[0]);
    }
    m.setFixture(1);
    blocked(m, /step clamps|chuck jaws/);
    m.setFixture(0);
    m.toggle();
    assert.equal(machineStatus(m).state, 'running');
    assert.match(runBlock(m), /Stop motion/);
    m.stop();
    assert.equal(machineStatus(m).state, 'ready');
    assert.equal(runBlock(m), undefined);
    m.sampleCut();
    assert.equal(machineStatus(m).state, 'running');
    for (let frame = 0; frame < 360; frame++) m.advance(1 / 60);
    assert.equal(machineStatus(m).state, 'complete');
    assert.equal(m.canUndo, true);
    const removed = m.stock.volume;
    m.reset();
    assert.equal(m.stock.volume, removed);
    assert.equal(m.canUndo, true);
    m.undo();
    assert.equal(m.canUndo, false);
    m.load(null);
    blocked(m, /blank/);
  });
}

test('Unimat · sample readiness uses the actual tailstock clearance before moving', () => {
  const m = new Machine(definitions['unimat-3']);
  const slide = m.slides.tailstock;
  m.toggleClamp(slide, false);
  blocked(m, /Tighten the tailstock/);
  m.move('Z', -20);
  m.moveSlide(slide, 0);
  m.toggleClamp(slide, false);
  const before = m.position;
  blocked(m, /Move tailstock back/);
  m.sampleCut();
  assert.equal(m.message, runBlock(m));
  assert.deepEqual(m.position, before);
  assert.equal(m.running, false);
});

test('CNC · Job and Run share a preview until a planning input changes', () => {
  const m = mill();
  const first = programPreview(m).plan;
  assert.ok(first);
  assert.equal(machineStatus(m).state, 'ready');
  assert.equal(programPreview(m).plan, first);
  m.move('X', 1);
  assert.notEqual(programPreview(m).plan, first);
  m.zero();
  assert.equal(programPreview(m).plan.origin.X, m.position.X);
  m.program = { source: 'G0 X-20 Y-18' };
  assert.ok(programPreview(m).plan);
  m.setFixture(1);
  m.moveStock(20, 6);
  blocked(m, /step clamps/);
  m.setFixture(0);
  assert.match(programPreview(m).error, /clamp/);
  assert.deepEqual(machineStatus(m), { state: 'fault', message: runBlock(m) });
  assert.equal(m.stock.volume, 0);
});

test('CNC · USB, program hold and runtime errors have distinct status and undo rules', () => {
  const m = mill();
  m.usb.toggle();
  blocked(m, /Ejecting/);
  m.advance(1);
  blocked(m, /Insert/);
  m.usb.toggle();
  blocked(m, /Inserting/);
  m.advance(1);
  m.program = { source: 'G1 Z-1 F120\nM0\nG1 X2' };
  m.runProgram();
  assert.equal(usbBlock(m), m.undoReason);
  assert.equal(machineStatus(m).state, 'running');
  m.advance(5);
  assert.ok(m.stock.volume > 0);
  assert.equal(machineStatus(m).state, 'paused');
  assert.equal(m.canUndo, false);
  assert.equal(programPreview(m).plan, m.job.plan);
  m.job.paused = false;
  m.advance(5);
  assert.equal(machineStatus(m).state, 'complete');
  assert.equal(m.canUndo, true);
  m.usb.toggle();
  blocked(m, /Ejecting/);
  m.advance(1);
  m.usb.toggle();
  m.advance(1);
  m.undo();
  m.program = { source: 'G0 Z3\nG0 Z-2' };
  m.runProgram();
  m.advance(5);
  assert.equal(machineStatus(m).state, 'fault');
  assert.match(machineStatus(m).message, /Rapid into stock/);
});

test('CNC · completion and errors use codes, inspection follows the released ID', () => {
  const m = mill();
  m.parts.items.push({id: 7}, {id: 8});
  m.report('separated', 'Cut finished', 7);
  assert.equal(machineStatus(m).state, 'complete');
  assert.equal(m.releasedPart.id, 7);
  m.parts.items.shift();
  assert.equal(m.releasedPart, undefined);
  m.report('fault', 'Contact during rapid travel');
  assert.equal(machineStatus(m).state, 'fault');
  m.message = 'Line 1 is selected';
  assert.equal(machineStatus(m).state, 'ready');
});
