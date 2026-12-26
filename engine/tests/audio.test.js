import test from 'node:test';
import assert from 'node:assert/strict';
import { MachineSound, MotorSound } from '../audio/audio.js';
import { Machine } from '../mechanics/machine.js';
import { parsePrint } from '../processes/printing/print-gcode.js';
import { definitions } from '../../tools/build/definitions.js';

// Record the target values, without needing an output device or a browser.
class Parameter {
  setTargetAtTime(value) {
    assert.ok(Number.isFinite(value));
    this.value = value;
  }
}
const node = () => ({ connect(next) { return next; }, start() {}, frequency: new Parameter() });
class FakeContext {
  state = 'suspended';
  sampleRate = 48000;
  currentTime = 0;
  levels = [];
  tones = [];
  createGain() {
    const gain = new Parameter();
    this.levels.push(gain);
    return { ...node(), gain };
  }
  createOscillator() {
    const oscillator = node();
    this.tones.push(oscillator.frequency);
    return oscillator;
  }
  createBuffer(_, length) { return { getChannelData: () => new Float32Array(length) }; }
  createBufferSource() { return node(); }
  createBiquadFilter() { return node(); }
  resume() { this.state = 'running'; }
  suspend() { this.state = 'suspended'; }
  close() { this.state = 'closed'; }
}

function enable(t, sound) {
  const previous = globalThis.AudioContext;
  globalThis.AudioContext = FakeContext;
  try { sound.toggle(); }
  finally {
    if (previous) globalThis.AudioContext = previous;
    else delete globalThis.AudioContext;
  }
  t.after(() => sound.dispose());
  return sound.context;
}

test('audio is opt-in, fades on pause, sleeps at idle and releases the context on exit', async t => {
  const sound = new MachineSound('mill');
  const model = { drive: { rpm: 1000 } };
  sound.update(model);
  assert.equal(sound.enabled, false);
  assert.ok(!sound.context);
  const ctx = enable(t, sound);
  assert.equal(ctx.tones.length, 0);
  assert.equal(ctx.levels[0].value, 0);
  sound.update(model);
  assert.equal(ctx.levels[0].value, 1);
  sound.update(model, true);
  assert.equal(ctx.levels[0].value, 0);
  await new Promise(resolve => setTimeout(resolve, 190));
  assert.equal(ctx.state, 'suspended');
  sound.update(model);
  assert.equal(ctx.state, 'running');
  assert.equal(ctx.tones.length, 3);
  sound.toggle();
  sound.update(model);
  assert.equal(ctx.levels[0].value, 0);
  sound.dispose();
  assert.equal(ctx.state, 'closed');
});

test('spindles have distinct harmonics and cutting noise follows actual material removal', t => {
  const mill = new Machine(definitions['sherline-5400']);
  const sound = new MachineSound('mill');
  const ctx = enable(t, sound);
  mill.drive.rpm = 1000;
  sound.update(mill);
  assert.equal(ctx.levels.at(-1).value, 0);
  mill.stock.volume += 1;
  sound.update(mill);
  assert.ok(ctx.levels.at(-1).value > 0);
  sound.update(mill);
  assert.equal(ctx.levels.at(-1).value, 0);
  const lathe = new MachineSound('lathe');
  const other = enable(t, lathe);
  lathe.update({ drive: { rpm: mill.drive.rpm } });
  assert.notEqual(ctx.tones[0].value, other.tones[0].value);
  const legacy = new MotorSound();
  const old = enable(t, legacy);
  legacy.update(1000);
  assert.equal(ctx.tones[0].value, old.tones[0].value);
  legacy.update(0);
  assert.equal(old.levels[0].value, 0);
});

test('P1P fans and CoreXY tones react to cooling and diagonal motion, independent of time-lapse', t => {
  const spec = definitions['bambu-p1p'], p = new spec.Model(spec);
  const sound = new MachineSound('printer');
  const ctx = enable(t, sound);
  sound.update(p);
  assert.equal(ctx.tones.length, 0);
  p.nozzle = 90;
  sound.update(p);
  assert.ok(ctx.levels.at(-1).value > 0);
  p.selectPrint(parsePrint('G90\nM83\nG1 X100 Y100 Z0.2 F6000\nG1 X125 Y125 E1 F60'));
  p.toggle();
  p.advance(p.remaining - 12);
  sound.update(p);
  assert.ok(ctx.levels[1].value > 0);
  assert.equal(ctx.levels[2].value, 0);
  assert.ok(ctx.levels[3].value > 0);
  const pitch = ctx.tones[0].value;
  p.timeScale = 600;
  sound.update(p);
  assert.equal(ctx.tones[0].value, pitch);
  p.switchPower();
  sound.update(p);
  assert.equal(ctx.levels[0].value, 0);
});

test('D1 projection is silent, gantry motors and air assist follow a simulated job', t => {
  const spec = definitions['xtool-d1'], laser = new spec.Model(spec);
  const sound = new MachineSound('laser');
  const ctx = enable(t, sound);
  sound.update(laser);
  assert.equal(ctx.tones.length, 0);
  laser.toggle();
  sound.update(laser);
  assert.ok(ctx.levels[1].value + ctx.levels[2].value > 0);
  const air = ctx.levels.at(-1).value;
  laser.settings.air = false;
  sound.update(laser);
  assert.ok(ctx.levels.at(-1).value < air);
  laser.stop();
  sound.update(laser);
  assert.equal(ctx.levels[0].value, 0);
});

test('LumenPnP sound follows gantry travel, vacuum and tape advance, and stops on a job pause', t => {
  const spec = definitions.lumenpnp, p = new spec.Model(spec);
  const sound = new MachineSound('pnp');
  const ctx = enable(t, sound);
  p.selectBoard('pulse');
  p.toggle();
  function sample(move, fraction = .5) {
    p.advance(move.time + fraction * (move.end - move.time) - p.elapsed);
    sound.update(p);
  }
  const { moves } = p.job;
  sample(moves[0]);
  assert.ok(ctx.levels[1].value > 0 && ctx.levels[2].value > 0);
  const pitch = ctx.tones[0].value;
  p.timeScale = 20;
  sound.update(p);
  assert.equal(ctx.tones[0].value, pitch);
  p.timeScale = 1;
  sample(moves.find(m => m.from.held[0] === null && m.to.held[0] === 0));
  const valve = ctx.levels[4].value;
  const feed = moves.find(m => m.to.indexed > m.from.indexed);
  sample(feed, .25);
  assert.ok(ctx.levels[3].value > 0, 'vacuum pump holds the first component');
  const tape = ctx.levels[4].value;
  assert.ok(tape > 0 && valve > tape);
  sample(feed, .51);
  assert.ok(ctx.levels[4].value > tape, 'the second sprocket hole passes during an 8 mm feed');
  p.toggle();
  sound.update(p);
  assert.equal(ctx.levels[0].value, 0);
});
