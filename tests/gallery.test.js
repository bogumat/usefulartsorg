import { modelPath } from '../tools/build/catalogue.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { machines } from '../tools/build/catalogue.js';
import { batchPreview, preparePreview, previewFit } from '../website/gallery/preview.js';
import {
  BufferAttribute, BufferGeometry, GLTFLoader, Group, Matrix3, Mesh,
  MeshBasicMaterial, MeshoptDecoder, Vector3,
} from '../engine/rendering/three.js';

// The geometry loader still creates real texture bindings without a browser.
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });

function inspect(model) {
  const byMaterial = new Map(), transparent = [];
  let meshes = 0;
  model.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    meshes++;
    const { material, geometry } = mesh;
    if (material.transparent) transparent.push(mesh.uuid);
    const count = geometry.index?.count ?? geometry.attributes.position.count;
    byMaterial.set(material.uuid, (byMaterial.get(material.uuid) ?? 0) + count);
  });
  return { byMaterial, transparent, meshes };
}

test('gallery batches keep all faces, materials, glass and turntable framing', async () => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let before = 0, after = 0;
  for (const { id } of machines) {
    const file = await readFile(modelPath(id));
    const { scene } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
    preparePreview(scene);
    const original = inspect(scene), fit = previewFit(scene);
    batchPreview(scene);
    const batched = inspect(scene), actual = previewFit(scene);
    assert.deepEqual(batched.byMaterial, original.byMaterial, id);
    assert.deepEqual(batched.transparent, original.transparent, id);
    assert.ok(actual.centre.distanceTo(fit.centre) < 1e-7, id);
    assert.ok(actual.size.distanceTo(fit.size) < 1e-7, id);
    assert.ok(Math.abs(actual.diameter - fit.diameter) < 1e-7, id);
    before += original.meshes;
    after += batched.meshes;
  }
  assert.ok(after < before / 2, after + ' meshes from ' + before);
});

test('gallery applies transforms in float precision without rewriting shared quantised data', () => {
  const model = new Group(), material = new MeshBasicMaterial();
  const source = new BufferGeometry();
  const position = new Int16Array([32767,0,0, 0,32767,0, 0,0,32767]);
  const normal = new Int8Array(9).fill(73);
  const uv = new Uint16Array([0,1, 1,65535, 4096,0]);
  source.setAttribute('position', new BufferAttribute(position.slice(), 3, true));
  source.setAttribute('normal', new BufferAttribute(normal.slice(), 3, true));
  source.setAttribute('uv', new BufferAttribute(uv.slice(), 2, true));
  source.setIndex([0, 1, 2]);
  const one = new Mesh(source, material), two = new Mesh(source, material);
  two.rotation.x = .3;
  two.scale.set(2, 3, 4);
  two.position.set(3, 1, 2);
  model.add(one, two);
  preparePreview(model);
  const expected = new Vector3(1, 1, 1).applyNormalMatrix(new Matrix3().getNormalMatrix(two.matrixWorld));
  batchPreview(model);
  assert.equal(model.children.length, 1);
  const { attributes, index } = model.children[0].geometry;
  assert.deepEqual(Array.from(index.array), [0,1,2,3,4,5]);
  assert.deepEqual(Array.from(attributes.uv.array), [...uv, ...uv]);
  assert.equal(attributes.uv.normalized, true);
  assert.equal(attributes.position.getX(3), 5);
  assert.ok(new Vector3().fromBufferAttribute(attributes.normal, 3).distanceTo(expected) < 1e-7);
  assert.deepEqual(source.attributes.position.array, position);
  assert.deepEqual(source.attributes.normal.array, normal);
});
