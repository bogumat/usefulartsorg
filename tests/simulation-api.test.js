import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { SimulationClock } from '../engine/simulation/clock.js';
import { definitions } from '../tools/build/definitions.js';
import { checkModel } from '../tools/validation/models.js';
import { checkDefinition, checkInstance, checkUI } from '../tools/validation/simulation.js';
import { restoreSession, saveSession } from '../website/workshop/session.js';

class Fixture {
  constructor(spec) { this.spec = spec; this.busy = false; }
  advance() {}
  stop() {}
  reset() {}
  snapshot() { return {}; }
  restore() {}
}
const fixture = { asset: 'fixture', base: 'Vice', camera: [30, 18], axes: [], Model: Fixture, capabilities: {} };
const check = changes => checkDefinition('fixture', { ...fixture, ...changes });

test('a custom rig can have zero axes, but needs valid hardware, camera and exactly one model', () => {
  check({});
  assert.throws(() => check({ base: undefined }), /fixture: missing base/);
  assert.throws(() => check({ camera: [30, NaN] }), /camera/);
  assert.throws(() => check({ Model: undefined }), /constructor/);
  assert.throws(() => check({ process: {} }), /constructor/);
  const z = { id: 'Z', name: 'Jaw', limits: [0, 40] };
  check({ axes: [z] });
  assert.throws(() => check({ axes: [z, z] }), /unique/);
  assert.throws(() => check({ axes: [{ ...z, initial: 41 }] }), /limits/);
  assert.throws(() => check({ axes: [{ ...z, slide: {} }] }), /slide/);
});

test('build rejects malformed feature declarations before toolbar rendering', () => {
  for (const capabilities of [
    { views: 'Side' }, { views: ['Side', { name: 'Side' }] }, { views: [{ name: 'Side', when: true }] },
    { bench: true, views: ['Bench'] }, { fileFormats: 'G-code' }, { sound: 'vice-only' }, { resetReason: '' },
    { speedField: 'speed' }, { undo: 'no' },
  ]) assert.throws(() => check({ capabilities }), /fixture:/);
});

test('models and control modules implement the advertised operations', () => {
  const model = checkInstance('fixture', fixture);
  const instance = capabilities => checkInstance('fixture', { ...fixture, capabilities });
  assert.throws(() => checkInstance('fixture', { ...fixture, Model: class extends Fixture { restore = null; } }), /restore/);
  assert.throws(() => instance({ undo: true }), /undo/);
  assert.throws(() => instance({ speeds: [1, 2], speedField: 'speed' }), /speed/);
  assert.throws(() => instance({ keypad: true }), /panel.press/);
  assert.throws(() => instance({ extruder: true }), /jogExtruder/);
  const ui = { Controls() {}, Run() {}, Guide() {}, bind() {}, machineStatus: () => ({ state: 'ready', message: '' }) };
  checkUI('fixture', ui, model);
  for (const name of Object.keys(ui)) {
    assert.throws(() => checkUI('fixture', { ...ui, [name]: undefined }, model), new RegExp(name));
  }
  assert.throws(() => checkUI('fixture', { ...ui, machineStatus: () => 'Ready' }, model), /state and message/);
});

test('a missing handwheel fails validation even when the slide exists', async () => {
  const bytes = await readFile(new URL('../machines/_template/assets/model.glb', import.meta.url));
  const spec = { ...fixture, axes: [{ slide: { node: 'SlidingJaw' }, wheel: { node: 'MissingWheel' } }] };
  await assert.rejects(checkModel('fixture.glb', bytes, spec), /missing rig node MissingWheel/);
});

for (const [id, spec] of Object.entries(definitions)) {
  test(id + ' · clock, lifecycle and session round trip', async t => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    const data = new Map();
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
      getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)),
    } });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
      else delete globalThis.sessionStorage;
    });
    const model = checkInstance(id, spec);
    const clock = new SimulationClock(model);
    clock.speed = clock.speeds.at(-1);
    clock.tick(0);
    clock.tick(16);
    model.stop();
    assert.equal(await saveSession(id, model), '');
    assert.ok(data.size);
    const restored = restoreSession(id, spec);
    assert.equal(restored.spec, spec);
    assert.equal(new SimulationClock(restored).speed, clock.speed);
    assert.equal(typeof restored.busy, 'boolean');
    restored.reset();
    restored.advance(1 / 60);
    assert.equal(typeof restored.busy, 'boolean');
  });
}
