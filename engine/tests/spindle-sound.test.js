import test from 'node:test';
import assert from 'node:assert/strict';
import { spindle } from '../audio/spindle.js';
import { Machine } from '../mechanics/machine.js';
import { definitions } from '../../tools/build/definitions.js';

function listen(m, lathe = false) {
  const state = {};
  return (dt = 1/60) => {
    const voices = {};
    function record(name, hz, level, options) {
      assert.ok(Number.isFinite(hz) && hz > 0, name);
      assert.ok(Number.isFinite(level) && level > 0, name);
      assert.ok(!(name in voices), name);
      voices[name] = { hz, level, ...options };
    }
    spindle(m, { tone: record, noise: record, hit: record }, state, dt, lathe);
    return voices;
  };
}

function mill() {
  const m = new Machine(definitions['sherline-5400']);
  m.changeTool(m.process.tools[0]);
  return m;
}

test('bare RPM drives the mill, with a fixed buzz and moving harmonics', () => {
  const drive = { rpm: 1000 }, read = listen({ drive });
  const low = read();
  drive.rpm *= 2;
  const high = read();
  assert.equal(high.buzz.hz, low.buzz.hz);
  assert.equal(high.whine.hz, 2 * low.whine.hz);
  assert.ok(high.brushes.level > low.brushes.level);
  drive.rpm = 0;
  assert.deepEqual(read(), {});
});

test('Unimat winding changes the drive family, belt changes the chuck, both coast', () => {
  const m = new Machine(definitions['unimat-3']), read = listen(m, true);
  m.setPower(m.drive, 'slow');
  m.advance(2);
  const low = read();
  assert.equal(low.drive7.hz, 7 * 83);
  m.setPower(m.drive, 'fast');
  m.advance(.01);
  const changing = read();
  assert.ok(changing.drive7.hz > low.drive7.hz && changing.drive7.hz < 7 * 118);
  m.advance(2);
  const high = read();
  assert.equal(high.whine.hz, 23 * 118);
  assert.ok(high.brushes.level > low.brushes.level);
  m.setPower(m.drive, 'off');
  m.advance(.1);
  const coast = read();
  assert.ok(coast.whine.hz < high.whine.hz);
  assert.ok(coast.belt.pulse < high.belt.pulse);
  m.advance(2);
  assert.deepEqual(read(), {});
  m.drive.setBelt('BC·1');
  m.toggle();
  m.advance(2);
  const slowChuck = read();
  assert.equal(slowChuck.whine.hz, high.whine.hz);
  assert.equal(slowChuck.belt.pulse, 200/60);
});

test('CNC progress uses physical screw rates and stays silent during dwell and hold', () => {
  const m = mill(), read = listen(m);
  m.jog('X', 1);
  assert.ok(!read().stepX);
  m.setCnc(true);
  m.jog('X', 1);
  assert.equal(read().stepX.hz, 6 * 200 / 1.27);
  m.stop();
  m.job = { current: { from: { X: 5, Y: 2, Z: 4 }, to: { X: 1, Y: 4, Z: 4 }, seconds: 2 } };
  const feed = read();
  assert.equal(feed.stepX.hz, 2 * 200 / 1.27);
  assert.equal(feed.stepY.hz, feed.stepX.hz / 2);
  assert.ok(!feed.stepZ);
  m.playback = 20;
  assert.deepEqual(read(), feed);
  m.job.paused = true;
  assert.deepEqual(read(), {});
  m.job.paused = false;
  m.job.current.to = m.job.current.from;
  assert.deepEqual(read(), {});
});

test('fresh chip volume, flute count and material drive the milling texture', () => {
  const m = mill(), read = listen(m);
  m.toggle();
  m.advance(2);
  assert.ok(!read().cut);
  m.move('Z', m.axes.Z.position - 1);
  m.advance(.05);
  const first = read(.05);
  assert.ok(first.entry);
  assert.equal(first.cut.pulse, 4 * (1000/60));
  assert.equal(first.teeth5.hz, first.cut.pulse * 5);
  assert.equal(first.teeth10.hz, first.cut.pulse * 10);
  assert.equal(first.teeth10.pulse, m.drive.rpm / 60);
  m.move('X', 3);
  m.advance(.05);
  const pass = read(.05);
  assert.ok(pass.cut && !pass.entry);
  m.move('X', 0);
  m.advance(.05);
  assert.ok(!read(.05).cut);

  function sample(tool, material, volume, playback = 1, feeding = false) {
    const machine = { drive: { rpm: 1000 }, stock: { volume: 0, spec: { material } }, tool, playback, feeding };
    const next = listen(machine);
    next();
    machine.stock.volume = volume;
    return next(.05);
  }
  const [large, small] = m.process.tools;
  const brass = sample(small, 'Brass', 1);
  assert.equal(brass.cut.pulse, first.cut.pulse / 2);
  assert.deepEqual(sample(small, 'Brass', 20, 20, true), brass);
  assert.deepEqual(sample(small, 'Brass', 1, 20), brass);
  assert.ok(sample(small, 'Brass', 2).cut.level > brass.cut.level);
  assert.ok(sample(small, 'Acetal', 1).cut.level < brass.cut.level);
  assert.ok(sample(large, 'Aluminium', 1).rasp.hz > first.rasp.hz);
});

test('a shallow hand feed bridges the grid gaps and releases on stopping or retracting', () => {
  for (const fps of [30, 60, 120]) {
    const m = mill(), read = listen(m);
    const frame = () => {
      m.advance(1 / fps);
      return read(1 / fps);
    };
    m.toggle();
    m.advance(1);
    read();
    const top = m.process.datum(m.blank).Z;
    m.move('Z', top - .1);
    assert.ok(frame().entry);
    for (let i = 0; i < fps / 2; i++) frame();
    assert.ok(!frame().cut);
    let entries = 0, gaps = 0;
    for (let i = 1; i <= 2 * fps; i++) {
      const before = m.stock.volume;
      m.move('X', i / fps);
      const v = frame();
      if (v.entry) entries++;
      if (entries && before === m.stock.volume) gaps++;
      if (entries) assert.ok(v.cut, 'contact dropped at ' + fps + ' fps, frame ' + i);
    }
    assert.equal(entries, 1);
    assert.ok(gaps > 0);
    m.move('Z', top);
    assert.ok(!frame().cut);
    m.move('Z', top - .1);
    m.move('X', 0);
    assert.ok(!frame().cut);
  }
});

test('mill load does not survive replacing a blank, undoing or pausing', () => {
  const m = mill(), read = listen(m);
  m.toggle();
  m.advance(1);
  read();
  m.stock.volume++;
  assert.ok(read().cut);
  m.stock.volume--;
  assert.ok(!read().cut);
  m.stock.volume++;
  assert.ok(read().cut);
  m.job = { paused: true };
  assert.deepEqual(read(), {});
  m.job = null;
  assert.ok(!read().cut);
  m.stock.volume++;
  assert.ok(read().cut);
  m.load(m.blank);
  m.toggle();
  m.advance(.1);
  assert.ok(!read().cut);
});

test('a newly fitted drill only pulses on a new bore, not a retrace or turning', () => {
  const m = new Machine(definitions['unimat-3']), read = listen(m, true);
  const slide = m.slides.tailstock;
  m.fitAttachment(slide, slide.spec.socket.tools[1], true);
  m.toggleClamp(slide, false);
  m.moveSlide(slide, 0);
  m.toggleClamp(slide, false);
  m.toggle();
  m.advance(2);
  assert.ok(!read().cut);
  m.move('Q', 4);
  m.advance(.05);
  assert.equal(read().cut.pulse, 2 * m.drive.rpm / 60);
  m.move('Q', 0);
  m.advance(.05);
  m.move('Q', 4);
  m.advance(.05);
  assert.ok(!read().cut);
  m.move('X', 10.7);
  m.advance(.05);
  assert.equal(read().cut.pulse, m.drive.rpm / 60);
});

test('parting ends the rasp with one breakthrough, undo and replacement stay quiet', () => {
  const m = new Machine(definitions['unimat-3']), read = listen(m, true);
  m.changeTool(m.process.tools.find(t => t.shape === 'groove'));
  m.toggle();
  m.advance(.2);
  read();
  m.move('X', 9);
  m.advance(.05);
  assert.ok(read().edge);
  m.move('X', 0);
  m.advance(.05);
  assert.deepEqual(Object.keys(read()), ['breakthrough']);
  assert.deepEqual(read(), {});
  m.undo();
  assert.deepEqual(read(), {});
  m.load(m.blank);
  m.stock.volume = 200;
  m.toggle();
  m.advance(.05);
  assert.ok(!read().cut);
});
