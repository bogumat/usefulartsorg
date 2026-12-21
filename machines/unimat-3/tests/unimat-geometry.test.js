import { modelPath } from '../../../tools/build/catalogue.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Box3, GLTFLoader, MeshoptDecoder, Raycaster, Vector3 } from '../../../engine/rendering/three.js';

// The loader needs a bitmap decoder in Node. Only inspect texture bindings here.
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });

const mm = .001;
const near = (actual, expected) =>
  assert.ok(Math.abs(actual / mm - expected) < .02, actual / mm + ' vs ' + expected + ' mm');

for (const id of ['unimat-3', 'unimat-3-cabinet']) {
  const file = await readFile(modelPath(id));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  scene.updateMatrixWorld(true);
  const base = scene.getObjectByName('Unimat');
  const node = name => base.getObjectByName(name);
  const centre = node('Chuck').getWorldPosition(new Vector3());

  test(id + ' · both centres sit 46 mm above the ways and the feet meet the tray', () => {
    near(new Box3().setFromObject(base, true).min.y, 55);
    for (const z of [4, 56]) {
      const ray = new Raycaster(new Vector3(.05, centre.y, z * mm), new Vector3(0, -1, 0));
      near(ray.intersectObject(base)[0].distance, 46);
    }
    const quill = node('Quill').getWorldPosition(new Vector3());
    near(quill.y - centre.y, 0);
    near(quill.z - centre.z, 0);
  });

  test(id + ' · Ø10.2 spindle bore passes through the guard, spindle and open chuck', () => {
    function probe(radius) {
      const origin = centre.clone().add(new Vector3(-.15, radius * mm, 0));
      return new Raycaster(origin, new Vector3(1, 0, 0), 0, .2).intersectObject(base);
    }
    for (const radius of [-5.05, 0, 5.05]) assert.equal(probe(radius).length, 0);
    for (const radius of [-5.15, 5.15]) assert.ok(probe(radius).length > 0);
  });

  test(id + ' · all three plates are textured and each scale turns with its own feed', () => {
    for (const name of ['EMCO_data_plate', 'GeTeG_motor_plate', 'Longitudinal_feed_plate']) {
      assert.ok(node(name).material.map, name);
    }
    for (const wheel of ['LeadWheel', 'TailWheel', 'CrossWheel']) {
      assert.ok(node(wheel).getObjectByName(wheel + '_graduations').material.map, wheel);
    }
  });
}
