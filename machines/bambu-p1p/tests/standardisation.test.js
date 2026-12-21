import test from 'node:test';
import assert from 'node:assert/strict';
import spec from '../simulation/definition.js';
import { Printer, releaseLift } from '../simulation/mechanics.js';
import { machineStatus, printBlocker } from '../simulation/status.js';
import { parsePrint } from '../../../engine/processes/printing/print-gcode.js';

const path = 'G90\nM83\nG1 X100 Y100 Z0.2 F6000\nG1 X125 E1 F60';
function prepared() {
  const p = new Printer(spec);
  p.selectPrint(parsePrint(path,'example.gcode'));
  return p;
}

function paused() {
  const p = prepared();
  p.toggle();
  p.advance(p.remaining - 5);
  p.stop();
  assert.ok(p.run && p.canFlex && p.fraction > 0);
  return p;
}

test('P1P · shared status follows actual interlocks, job progress and power recovery', () => {
  const p = prepared();
  const state = () => machineStatus(p).state;
  assert.equal(state(),'ready');
  p.loaded = false;
  assert.equal(state(),'blocked');
  assert.equal(machineStatus(p).message,printBlocker(p));
  p.loaded = true;
  p.calibration = 5;
  assert.equal(state(),'running');
  assert.match(printBlocker(p),/calibration/);
  p.advance(6);
  p.toggle();
  assert.equal(state(),'running');
  p.toggleCover();
  assert.equal(state(),'running');
  p.advance(1);
  assert.equal(state(),'blocked');
  assert.match(printBlocker(p),/cover/);
  p.toggleCover();
  p.advance(1);
  assert.equal(state(),'paused');
  p.switchPower();
  assert.equal(state(),'off');
  p.switchPower();
  assert.match(machineStatus(p).message,/power loss/);
  p.toggle();
  p.advance(p.remaining+1);
  assert.equal(state(),'complete');
  p.toggleSheet();
  p.advance(2);
  assert.equal(state(),'complete');
  assert.ok(p.canFlex);
  p.parts.failed = true;
  assert.equal(state(),'complete', 'basic part physics does not disable a finished print');
});

test('P1P · clearing an uploaded print is reversible without moving the axes or restarting heaters', () => {
  const p = paused();
  const { plan, run, fraction, progress, palette, hotend, heatbed } = p;
  p.clear();
  assert.equal(p.progress,0);
  assert.ok(p.canUndo);
  const parked = p.axes.Z.position;
  p.advance(90);
  p.timeScale = 4;
  assert.ok(p.undo());
  assert.equal(p.plan,plan);
  assert.equal(p.run,run);
  assert.equal(p.fraction,fraction);
  assert.equal(p.progress,progress);
  assert.equal(p.palette,palette);
  assert.equal(p.timeScale,4);
  assert.equal(p.axes.Z.position,parked);
  assert.equal(p.hotend,0);
  assert.equal(p.heatbed,0);
  assert.equal(p.printing,false);
  assert.deepEqual(machineStatus(p),{ state:'paused', message:'Print paused' });
  assert.equal(p.undo(),false);
  p.toggle();
  assert.ok(p.warming > 0);
  assert.equal(p.hotend,hotend);
  assert.equal(p.heatbed,heatbed);
  p.advance(p.remaining+1);
  assert.ok(p.done);
  p.clear();
  assert.ok(p.undo());
  assert.ok(p.done && p.canFlex);
});

test('P1P · undo cannot replace a later job or restore plastic through the nozzle', () => {
  const p = paused();
  p.clear();
  p.move('Z',0);
  assert.equal(p.undo(),false);
  p.move('Z',20);
  assert.ok(p.canUndo);
  p.reading = true;
  assert.equal(p.undo(),false);
  p.reading = false;
  p.selectPrint(parsePrint(path,'new.gcode'));
  assert.equal(p.undo(),false);
  assert.equal(p.fileName,'new.gcode');
  p.toggle();
  p.stop();
  p.clear();
  assert.ok(p.canUndo);
  p.toggle();
  assert.equal(p.undo(),false);
  p.stop();
  assert.equal(p.undo(),false);
  assert.equal(p.progress,0);
});

test('P1P · undo flex consumes only the released pieces and rejects a missing piece', async () => {
  const p = paused();
  const run = p.run;
  p.liftPlate(releaseLift);
  assert.equal(p.undo(),false);
  await p.parts.ready;
  p.advance(.1);
  assert.equal(p.parts.items.length,1);
  assert.ok(p.undo());
  assert.equal(p.parts.items.length,0);
  assert.equal(p.run,run);
  assert.ok(p.canFlex && !p.printing);
  p.liftPlate(releaseLift);
  p.advance(.1);
  p.parts.remove(p.parts.items[0]);
  assert.equal(p.undo(),false);
});

test('P1P · cleared loose pieces regain live bodies without overwriting newer material', async () => {
  const p = paused();
  p.liftPlate(releaseLift);
  await p.parts.ready;
  for (let i = 0; i < 150; i++) p.advance(1/60);
  const [part] = p.parts.items;
  assert.ok(p.onPlate(part));
  p.clear();
  assert.ok(p.canUndo);
  p.parts.create(part.stock,part.position,part.rotation);
  p.advance(.1);
  assert.equal(p.undo(),false);
  p.parts.remove(p.parts.items[0]);
  assert.ok(p.undo());
  p.advance(.1);
  const [restored] = p.parts.items;
  assert.equal(restored.id,part.id);
  assert.equal(restored.stock,part.stock);
  assert.notEqual(restored.body,part.body);
  assert.ok(p.onPlate(restored));
});

test('P1P · one manual feed or waste removal can be undone without rewinding the print', () => {
  const p = paused();
  const { run, progress, waste } = p;
  p.move('Z',191);
  p.nozzle = p.hotend = 220;
  const before = p.reelTravel[p.reel];
  p.jogExtruder();
  assert.equal(p.undo(),false);
  p.advance(3);
  const length = p.strands[0].length;
  const travel = p.reelTravel[p.reel];
  assert.ok(length > 0 && travel > before);
  p.jogExtruder();
  p.advance(3);
  assert.ok(p.undo());
  assert.equal(p.strands.length,1);
  assert.equal(p.strands[0].length,length);
  assert.equal(p.reelTravel[p.reel],travel);
  assert.equal(p.undo(),false);
  p.clearWaste();
  assert.equal(p.waste.length,0);
  assert.ok(p.undo());
  assert.equal(p.waste,waste);
  assert.equal(p.strands[0].length,length);
  assert.equal(p.run,run);
  assert.equal(p.progress,progress);
  p.clearWaste();
  p.toggle();
  assert.equal(p.undo(),false);
});

test('P1P · recovering a multi-AMS job reselects its tool, with power recovery kept distinct', () => {
  const p = new Printer(spec);
  p.selectPrint(parsePrint(path+'\nM620 S5A\nT5\nM621 S5A\nG1 Y115 E1'));
  p.toggle();
  p.advance(p.remaining - 1);
  p.stop();
  assert.equal(p.bank,1);
  const reel = p.filament;
  p.clear();
  assert.equal(p.bank,0);
  assert.ok(p.undo());
  assert.equal(p.bank,1);
  assert.equal(p.slot,1);
  assert.equal(p.filament,reel);
  assert.equal(p.status,'Paused');
  p.switchPower();
  p.switchPower();
  assert.match(p.status,/Power loss/);
  p.toggle();
  p.advance(p.remaining + 1);
  assert.ok(p.done);
  p.clear();
  p.setAms(false);
  assert.equal(p.undo(),false);
  assert.match(printBlocker(p),/AMS/);
});

test('P1P · an LCD unload invalidates an earlier feed instead of rewinding the reel', () => {
  const p = prepared();
  p.hotend = p.nozzle = 220;
  p.jogExtruder();
  p.advance(3);
  assert.ok(p.canUndo);
  p.panel.go('feed');
  p.panel.tap(110,20);
  assert.equal(p.loaded,false);
  const travel = p.reelTravel[p.reel];
  assert.equal(p.undo(),false);
  assert.equal(p.reelTravel[p.reel],travel);
});
