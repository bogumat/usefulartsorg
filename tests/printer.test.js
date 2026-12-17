import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Box3, GLTFLoader, MeshoptDecoder, Vector3 } from '../src/three.js';
import { machines } from '../machines/catalogue.js';
import { definitions } from '../src/workshop/definitions.js';
import { Printer, segments } from '../src/workshop/printer.js';
import { bindPrinter } from '../src/workshop/printer-mesh.js';
import { actionHint, controlFor } from '../src/workshop/interactions.js';
import { restoreSession, saveSession } from '../src/workshop/session.js';

const id = 'bambu-p1p';
const spec = definitions[id];
const near = (a, b, tolerance = .001) => assert.ok(Math.abs(a-b) < tolerance, a + ' vs ' + b);
const world = part => part.getWorldPosition(new Vector3()).multiplyScalar(1000);

async function bind(model) {
  const file = await readFile(new URL('../machines/' + id + '.glb', import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  return bindPrinter(scene, model);
}

test('P1P · catalogue, lid hinge and four reels belong to the removable AMS', async () => {
  assert.equal(machines.find(entry => entry.id === id).model, 'Bambu Lab P1P');
  const model = new Printer(spec), rig = await bind(model);
  const ams = rig.node('AMS'), lid = rig.node('AMSLid');
  const top = object => new Box3().setFromObject(object, true).max.y;
  assert.ok(ams.visible && ams.parent === rig.base);
  assert.equal(lid.parent, ams);
  assert.ok(top(ams) > top(rig.node('Chassis')) + .22);
  const pivot = world(lid), closed = top(lid);
  model.lid.set(1, true);
  model.advance(1);
  rig.update();
  assert.deepEqual(world(lid), pivot);
  assert.ok(top(lid) > closed + .15);
  for (const [object, action] of rig.targets) {
    let pickable = false;
    object.traverse(part => {
      if (part.isMesh && controlFor(part, rig.targets) === action) pickable = true;
    });
    assert.ok(pickable && actionHint(action).every(Boolean), object.name);
  }
  model.slot = 2;
  model.jog('X', 1);
  model.setAms(false);
  rig.update();
  assert.equal(ams.visible, false);
  assert.equal(model.feed, 0);
  assert.equal(model.lid.value, 0);
  assert.equal(model.busy, false);
  for (let i=1; i<=4; i++) assert.equal(rig.node('Spool'+i).parent, ams);
  model.setAms(true);
  rig.update();
  assert.ok(ams.visible);
  assert.equal(model.feed, 2);
  near(model.axes.X.position, 138);
  near(top(lid), closed);
});

test('P1P · head, gantry, bed and moving lines follow the 256 mm travel limits', async () => {
  const model = new Printer(spec), rig = await bind(model);
  for (const x of [0,256]) for (const y of [0,256]) for (const z of [0,256]) {
    for (const [axis, target] of Object.entries({ X: x, Y: y, Z: z })) {
      model.command(axis, target ? 500 : -20);
    }
    rig.update();
    const tip = world(rig.node('Toolhead')), plate = world(rig.node('Bed'));
    near(tip.x - plate.x, x - 128);
    near(plate.z - tip.z, y - 128);
    near(tip.y - plate.y, z);
    for (const line of rig.node('Moving feed').children) {
      assert.ok(line.geometry.attributes.position.array.every(Number.isFinite));
    }
  }
  for (const size of [.1,1,10]) {
    model.jogSize = size;
    model.jog('Z', -1);
  }
  near(model.axes.Z.position, 244.9);
});

test('P1P · the nozzle follows the last deposited point and previous colours survive AMS changes', async () => {
  const model = new Printer(spec), rig = await bind(model);
  const vase = rig.node('Vase');
  model.slot = 1;
  model.toggle();
  model.advance(5);
  rig.update();
  const tip = world(rig.node('Toolhead'));
  const end = new Vector3().fromBufferAttribute(vase.geometry.attributes.position, 2*model.layers.length + 1);
  near(tip.distanceTo(vase.localToWorld(end).multiplyScalar(1000)), 0, .1);
  assert.notEqual(rig.node('Spool2').rotation.x, 0);
  near(rig.node('Spool3').rotation.x, 0);
  model.slot = 2;
  model.advance(2);
  rig.update();
  model.setAms(false);
  assert.equal(model.printing, false);
  model.move('Z', 0);
  near(model.axes.Z.position, 16.8);
  model.toggle();
  model.advance(40);
  rig.update();
  assert.ok(model.done && !model.busy);
  assert.equal(vase.geometry.drawRange.count, 6 * segments);
  assert.deepEqual(vase.geometry.groups.map(group => group.materialIndex), [1,2,0]);
  model.clear();
  rig.update();
  assert.equal(vase.visible, false);
  assert.equal(vase.geometry.groups.length, 0);
  assert.equal(model.ams, false);
});

test('P1P · tab storage remembers a detached AMS, chosen slot and paused work', () => {
  const memory = new Map();
  globalThis.sessionStorage = { setItem: (k,v) => memory.set(k,v), getItem: k => memory.get(k) };
  try {
    const model = new Printer(spec);
    model.slot = 1;
    model.setAms(false);
    model.toggle();
    model.advance(4 + 1/96);
    near(model.axes.Z.position, 9.625);
    saveSession(id, model);
    const restored = restoreSession(id, spec);
    assert.equal(restored.ams, false);
    assert.equal(restored.axes.Z.ticks, model.axes.Z.ticks);
    assert.equal(restored.printing, false);
    assert.deepEqual(restored.layers, model.layers);
    restored.setAms(true);
    assert.equal(restored.feed, 1);
    restored.toggle();
    restored.advance(1);
    assert.equal(restored.layers.at(-1), 1);
    restored.lid.set(.57);
    saveSession(id, restored);
    near(restoreSession(id, spec).lid.value, .57);
  } finally { delete globalThis.sessionStorage; }
});
