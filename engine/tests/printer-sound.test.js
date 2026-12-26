import test from 'node:test';
import assert from 'node:assert/strict';
import spec from '../../machines/bambu-p1p/simulation/definition.js';
import { printer } from '../audio/printer.js';
import { parsePrint } from '../processes/printing/print-gcode.js';
import { purge } from '../processes/printing/purge.js';

function workshop(code) {
  const p = new spec.Model(spec), state = {};
  if (code) {
    p.selectPrint(parsePrint('G90\nM83\n' + code));
    p.toggle();
  }
  function listen(dt = 1/60) {
    const voices = {};
    const record = (name, hz, level, options) => {
      assert.ok(Number.isFinite(hz) && hz > 0 && Number.isFinite(level) && level > 0, name);
      assert.ok(!(name in voices), name);
      voices[name] = { hz, level, options };
    };
    printer(p, { tone: record, noise: record, hit: record }, state, dt);
    return voices;
  }
  return { p, listen };
}

test('P1P · signed CoreXY velocities transpose the motor orders and leave the frame resonance fixed', () => {
  const { p, listen } = workshop('G1 Z0.2 F600\nG1 X100 E4 F6000\nG1 X150 Y50 E3\nG1 X200 Y0 E3');
  p.advance(p.remaining - p.printDuration + .4);
  const straight = listen();
  assert.equal(straight['motor-a'].hz, 500);
  assert.equal(straight['motor-b'], undefined);
  assert.equal(straight['motor-a'].level, .48 * Math.sqrt(2 * 100 / 115));
  assert.equal(straight.frame.hz, 500);
  p.timeScale = 600;
  assert.deepEqual(listen(), straight);
  p.mode = 2;
  assert.equal(listen()['motor-a'].hz, 620);
  p.mode = 3;
  const fast = listen();
  assert.equal(fast['motor-a'].hz, 830);
  assert.equal(fast.frame.hz, straight.frame.hz);
  p.timeScale = 1;
  p.mode = 1;
  p.advance(.8);
  const diagonal = listen();
  assert.ok(Math.abs(diagonal['motor-a'].hz - 500 * Math.SQRT2) < .01);
  assert.equal(diagonal['motor-b'], undefined);
  p.advance(.7);
  const back = listen();
  assert.equal(back['motor-a'], undefined);
  assert.equal(back['motor-b'].hz, diagonal['motor-a'].hz);
  assert.ok(back.frame.level > listen(.2).frame.level);
});

test('P1P · lift, heating, purge, wipe and transfer follow the service path', () => {
  const { p, listen } = workshop('G1 X10 Y10 Z0.2 F6000\nG1 X110 E4');
  const warm = p.warming;
  p.advance(p.approach * .5);
  const lift = listen();
  assert.equal(lift.bed.hz, 675); // 12 mm/s nominal, 18 mm/s at peak of eased lift
  assert.equal(lift['bed-half'].hz, lift.bed.hz / 2);
  assert.equal(lift['motor-a'], undefined);
  p.advance(p.approach + 1);
  assert.ok(p.warming < warm && p.warming > 0);
  assert.deepEqual(Object.keys(listen()).sort(), ['hotend-air', 'hotend-spin']);
  p.advance(p.warming + 1);
  assert.ok(listen().extruder);
  p.advance(purge.duration - 1 + .1);
  const wipe = listen();
  assert.ok(wipe.purge && wipe.wiper && wipe['motor-a']);
  assert.equal(wipe.extruder, undefined);
  assert.equal(listen().purge, undefined);
  p.advance(purge.wipe + .2);
  const transfer = listen();
  assert.ok(transfer.bed && transfer['motor-b']);
  assert.equal(transfer.wiper, undefined);
  p.stop();
  assert.deepEqual(Object.keys(listen()).sort(), ['hotend-air', 'hotend-spin']);
});

test('P1P · independent cooling, signed extrusion, AMS and calibration pulses', () => {
  const { p, listen } = workshop();
  assert.deepEqual(listen(), {});
  p.fan = 40;
  const low = listen();
  assert.equal(low['hotend-air'], undefined);
  p.fan = 100;
  p.hotend = p.nozzle = 210;
  const fans = listen();
  assert.ok(fans['part-air'].level > low['part-air'].level);
  assert.ok(fans['part-spin'].hz > low['part-spin'].hz);
  p.jogExtruder();
  const forward = listen();
  assert.ok(forward['ams-feed']);
  p.stop();
  p.setAms(false);
  p.jogExtruder(-1);
  const reverse = listen();
  assert.ok(reverse.ams && reverse.extruder.hz > forward.extruder.hz);
  assert.equal(reverse['ams-feed'], undefined);
  p.toggleCover();
  const bare = listen();
  assert.ok(bare['hotend-air'] && bare.cover);
  assert.equal(bare['part-air'], undefined);
  assert.equal(bare.extruder, undefined);
  p.advance(1);
  p.toggleCover();
  assert.equal(listen()['part-air'], undefined);
  p.advance(1);
  assert.ok(listen().cover);
  p.calibration = 10;
  const buzz = listen();
  assert.equal(buzz.calibration.hz, 476);
  assert.equal(buzz.calibration.options.pulse, 16);
  assert.equal(buzz.rattle.options.pulse, 16);
});

test('P1P · one-shot handling cues survive short jogs and ignore stationary controls', () => {
  const { p, listen } = workshop();
  assert.deepEqual(listen(), {});
  p.jog('X', 1);
  assert.ok(listen().jog);
  assert.deepEqual(listen(), {});
  p.toggleSheet();
  assert.ok(listen().sheet);
  p.advance(2);
  p.toggleSheet();
  p.advance(.3);
  assert.deepEqual(listen(), {});
  p.advance(2);
  assert.ok(listen().sheet);
  p.lid.set(1, true);
  p.panel.inserted = false;
  assert.deepEqual(Object.keys(listen()), ['card']);
  p.advance(1);
  assert.deepEqual(Object.keys(listen()), ['lid']);
  assert.deepEqual(listen(), {});
});

test('P1P · restarting a straight move from idle excites the frame again', () => {
  const { p, listen } = workshop('G1 Z0.2 F600\nG1 X100 E4 F6000');
  p.advance(p.remaining - .5);
  const steady = listen();
  p.stop();
  assert.equal(listen().frame, undefined);
  p.toggle();
  const restart = listen();
  assert.equal(restart['motor-a'].hz, steady['motor-a'].hz);
  assert.ok(restart.frame.level > steady.frame.level);
});

test('P1P · sliced retraction, dwell, tool changes, and release stay distinct', () => {
  const { p, listen } = workshop('G1 X10 Y10 Z.2 F6000\nG1 X20 E1\nG1 E-1 F240\nG4 P500\nT1\nG1 X30 E1 F600');
  p.advance(p.remaining - 1.6);
  const retract = listen();
  assert.ok(retract.extruder && retract['ams-feed']);
  assert.equal(retract['motor-a'], undefined);
  assert.equal(retract.purge, undefined); // opting in mid-job
  p.advance(.3);
  assert.equal(listen().extruder, undefined);
  p.advance(.31);
  const swap = listen();
  assert.ok(swap['feed-change'] && swap.purge);
  assert.equal(listen()['feed-change'], undefined);
  p.advance(1);
  assert.equal(listen().extruder, undefined);
  p.liftPlate(10);
  assert.ok(listen().flex);
  p.liftPlate(32);
  assert.ok(listen().release);
  p.advance(.1);
  assert.ok(listen().reseat);
  assert.equal(listen().release, undefined);
});
