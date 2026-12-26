import test from 'node:test';
import assert from 'node:assert/strict';
import { MachineSound, MotorSound } from '../audio/audio.js';
import { Mixer } from '../audio/mixer.js';
import { hardware, impacts } from '../audio/handling.js';
import { Machine } from '../mechanics/machine.js';
import { definitions } from '../../tools/build/definitions.js';
import { audioDevice } from '../../website/audio-device.js';

// Check the audio graph without an output device. tools/audio/levels.mjs
// also renders representative poses through a real OfflineAudioContext.
class Parameter {
  setValueAtTime(value, time) {
    assert.ok(Number.isFinite(value) && Number.isFinite(time));
    this.value = value;
  }
  setTargetAtTime(value, time, seconds) {
    assert.ok(seconds > 0);
    this.setValueAtTime(value, time);
  }
}
const node = () => ({ connect(next) { return next; }, disconnect() {}, start() {}, stop() {}, frequency: new Parameter(), playbackRate: new Parameter() });
class FakeContext {
  state = 'suspended';
  sampleRate = 48000;
  currentTime = 0;
  sources = 0;
  stopped = 0;
  createGain() { return { ...node(), gain: new Parameter() }; }
  createOscillator() {
    this.sources++;
    return { ...node(), stop: () => this.stopped++ };
  }
  createBuffer(_, length) {
    const data = new Float32Array(length);
    return { getChannelData: () => data, duration: length / this.sampleRate };
  }
  createBufferSource() { return this.createOscillator(); }
  createBiquadFilter() { return { ...node(), Q: new Parameter() }; }
  async resume() { this.state = 'running'; }
  async suspend() { this.state = 'suspended'; }
  close() { this.state = 'closed'; }
}

function enable(t, sound) {
  const previous = globalThis.AudioContext;
  globalThis.AudioContext = FakeContext;
  try {
    if (sound.enabled) sound.unlock();
    else sound.toggle();
  } finally {
    if (previous) globalThis.AudioContext = previous;
    else delete globalThis.AudioContext;
  }
  t.after(() => sound.dispose());
  return sound.context;
}

test('workshop sound waits for a gesture, fades on pause, sleeps, resumes and releases the graph', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sound = new MachineSound('mill', true);
  const model = { drive: { rpm: 1000 } };
  sound.update(model);
  assert.ok(!sound.context);
  const ctx = enable(t, sound);
  assert.equal(ctx.sources, 0);
  sound.update(model);
  const count = ctx.sources;
  assert.ok(count > 0);
  assert.equal(sound.gain.gain.value, 1);
  sound.update(model, true);
  assert.equal(sound.gain.gain.value, 0);
  t.mock.timers.tick(1000);
  assert.equal(ctx.state, 'suspended');
  sound.update(model);
  assert.equal(ctx.state, 'running');
  assert.equal(ctx.sources, count);
  sound.toggle();
  sound.update(model);
  assert.equal(sound.gain.gain.value, 0);
  sound.dispose();
  assert.equal(ctx.state, 'closed');
});

test('a tab shares a device, releases machine voices independently, and can unmute mid-job', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previous = globalThis.AudioContext;
  const mill = new MachineSound('mill', false, audioDevice);
  globalThis.AudioContext = FakeContext;
  try {
    mill.prepare();
  } finally {
    if (previous) globalThis.AudioContext = previous;
    else delete globalThis.AudioContext;
  }
  // The first unmute must not construct a new device on the input path.
  const ctx = audioDevice.open(), music = {};
  assert.equal(ctx.state, 'suspended');
  assert.equal(ctx.sources, 0);
  audioDevice.wake(music);
  const model = { drive: { rpm: 1000 } };
  mill.toggle();
  mill.update(model);
  assert.equal(mill.context, ctx);
  const count = ctx.sources;
  assert.ok(count > 0);
  mill.update(model, true);
  t.mock.timers.tick(200);
  assert.equal(ctx.stopped, count, 'including the belt modulator');
  assert.equal(ctx.state, 'running', 'music is still playing');
  mill.update(model);
  assert.equal(ctx.sources, 2 * count);
  audioDevice.sleep(music);
  assert.equal(ctx.state, 'running', 'the mill is still turning');
  mill.dispose();
  assert.equal(ctx.stopped, ctx.sources);
  assert.equal(ctx.state, 'suspended');

  const lathe = new MachineSound('lathe', true, audioDevice);
  lathe.unlock();
  assert.equal(lathe.context, ctx);
  lathe.dispose();
  assert.equal(ctx.state, 'suspended');
});

test('legacy RPM input stays opt-in and voices release independently without per-frame allocation', t => {
  const sound = new MotorSound();
  sound.update(1000);
  assert.ok(!sound.context);
  const ctx = enable(t, sound);
  sound.update(1000);
  const count = ctx.sources;
  for (let i = 0; i < 100; i++) sound.update(1000 + i);
  assert.equal(ctx.sources, count);
  assert.equal(sound.mix.voices.get('buzz').pitch.value, 120);
  sound.update(0);
  for (const v of sound.mix.voices.values()) assert.equal(v.amp.gain.value, 0);
});

test('a pause or mute discards old material removal and a power cut silences fans', t => {
  const mill = new Machine(definitions['sherline-5400']);
  const sound = new MachineSound('mill');
  enable(t, sound);
  mill.drive.rpm = 1000;
  sound.update(mill);
  mill.stock.volume += 1;
  sound.update(mill);
  const contact = sound.mix.voices.get('cut');
  assert.ok(contact.amp.gain.value > 0);
  sound.update(mill, true);
  mill.stock.volume += 1;
  sound.update(mill);
  assert.equal(contact.amp.gain.value, 0);
  sound.toggle();
  mill.stock.volume += 1;
  sound.toggle();
  sound.update(mill);
  assert.equal(contact.amp.gain.value, 0);

  const spec = definitions['bambu-p1p'], p = new spec.Model(spec);
  const printer = new MachineSound('printer');
  enable(t, printer);
  p.nozzle = 90;
  printer.update(p);
  assert.ok(printer.mix.voices.get('hotend-air').gain > 0);
  p.switchPower();
  printer.update(p);
  assert.equal(printer.gain.gain.value, 0);
});

test('one-shots are debounced per contact and do not require a follow-up frame', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sound = new MachineSound('mill');
  const m = new Machine(definitions['sherline-5400']);
  const ctx = enable(t, sound);
  sound.update(m);
  t.mock.timers.tick(300);
  assert.equal(ctx.state, 'suspended');
  m.changeTool(m.process.tools[0]);
  sound.update(m);
  assert.equal(ctx.state, 'running');
  assert.equal(ctx.sources, 1);
  m.changeTool(m.process.tools[1]);
  sound.update(m);
  assert.equal(ctx.sources, 1);
  t.mock.timers.tick(300);
  assert.equal(ctx.state, 'running');
  t.mock.timers.tick(300);
  assert.equal(ctx.state, 'suspended');
});

test('every source, including the first impact, stays behind a fixed quiet output gain', () => {
  const ctx = new FakeContext(), mix = new Mixer(ctx, ctx.createGain());
  const trim = mix.output.gain.value;
  assert.ok(trim > .002 && trim < .003);
  for (let i = 0; i < 3; i++) {
    mix.begin(i);
    if (i !== 1) {
      mix.tone('motor', 440, .5);
      mix.noise('cut', 1700, .6);
      mix.hit('tool', 1200, .5, .04);
    }
    mix.end();
    assert.equal(mix.output.gain.value, trim);
  }
});

test('a pulsed motor can return to a steady tone and reuse its modulator', () => {
  const ctx = new FakeContext(), mix = new Mixer(ctx, ctx.createGain());
  for (const depth of [.85, 0, .4]) {
    mix.begin();
    mix.tone('motor', 500, .3, { pulse: 15, depth });
    mix.end();
    assert.equal(mix.voices.get('motor').depth.value, depth);
    assert.equal(ctx.sources, 2);
  }
});

test('fixture, cabinet, manual moves and switches sound once at the hardware', () => {
  const m = new Machine(definitions['unimat-3']);
  const s = {}, hits = [];
  const update = () => hardware(m, { hit: name => hits.push(name) }, s);
  update();
  const panel = Object.values(m.panels)[0];
  panel.set(1 - panel.value, true);
  panel.advance(.001);
  update();
  assert.deepEqual(hits, []);
  panel.advance(2);
  m.fixture.set(1);
  m.axes.X.moveTo(10);
  m.drive.setMode('on');
  update();
  update();
  assert.deepEqual(hits.sort(), ['fixture', 'panel', 'rocker', 'wheel']);
});

test('drops track downward speed, ignore held parts and reject resting jitter', () => {
  const part = { velocity: [0,0,0], stock: { spec: { material: 'Brass' } } };
  const curl = { kind: 'purge', vy: 0 };
  const model = { parts: { items: [part] }, waste: [curl] };
  const hits = [], s = {};
  const step = vy => {
    part.velocity[1] = curl.vy = vy;
    impacts(model, { hit: (...args) => hits.push(args) }, s);
  };
  step(-800);
  model.parts.grip = { part };
  step(20);
  assert.equal(hits[0][0], 'curl');
  model.parts.grip = null;
  step(-1200);
  step(50);
  step(-75);
  step(0);
  assert.equal(hits.length, 2);
  assert.equal(hits[1][0], 'drop');
  assert.ok(hits[1][2] > hits[0][2]);
});

test('LumenPnP sound follows the stroke, pickup, tape and alignment until paused', t => {
  const spec = definitions.lumenpnp, p = new spec.Model(spec);
  const sound = new MachineSound('pnp');
  enable(t, sound);
  const voice = name => sound.mix.voices.get(name);
  p.selectBoard('pulse');
  p.toggle();
  function sample(move, fraction = .5) {
    p.advance(move.time + fraction * (move.end - move.time) - p.elapsed);
    sound.update(p);
  }
  const { moves } = p.job;
  sample(moves[0]);
  assert.ok(voice('stepX').gain > 0 && voice('stepY').gain > 0);
  const pitch = voice('stepX').pitch.value;
  p.timeScale = 20;
  sound.update(p);
  assert.equal(voice('stepX').pitch.value, pitch);
  p.timeScale = 1;
  sample(moves.find(m => m.from.z !== m.to.z));
  assert.ok(voice('stepZ').gain > 0);
  sample(moves.find(m => m.from.held[0] === null && m.to.held[0] === 0));
  assert.ok(voice('valve').gain > 0);
  const feed = moves.find(m => m.to.indexed > m.from.indexed);
  sample(feed, .25);
  assert.ok(voice('pump').gain > 0 && voice('vacuum').gain > 0);
  assert.equal(voice('valve').gain, 0);
  const tape = voice('tape').gain;
  sample(feed, .51);
  assert.ok(voice('tape').gain > tape, 'the second sprocket hole passes during an 8 mm feed');
  sample(moves.find(m => m.action === 'align' && m.from.angles[0] !== m.to.angles[0]));
  assert.ok(voice('rotation').gain > 0);
  assert.equal(voice('tape').gain, 0);
  p.toggle();
  sound.update(p);
  for (const v of sound.mix.voices.values()) assert.equal(v.amp.gain.value, 0);
});
