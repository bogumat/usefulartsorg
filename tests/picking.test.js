import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BackSide, DoubleSide, Group, InstancedMesh, InterleavedBuffer, InterleavedBufferAttribute,
  Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, SphereGeometry, Vector3,
} from 'three';
import { acceleratePicking } from '../src/workshop/picking.js';

function compare(mesh, ray) {
  const expected = [];
  Mesh.prototype.raycast.call(mesh, ray, expected);
  const actual = [];
  mesh.raycast(ray, actual);
  assert.deepEqual(actual, expected);
  return actual.length;
}

test('CAD picking preserves face order, UVs, sides, draw ranges and moving shared meshes', () => {
  const root = new Group();
  const sphere = new SphereGeometry(1, 72, 48);
  for (const geometry of [sphere, sphere, sphere.toNonIndexed()]) root.add(new Mesh(geometry));
  acceleratePicking(root);
  assert.equal(root.children[0].raycast, root.children[1].raycast);
  for (const [i, mesh] of root.children.entries()) {
    assert.notEqual(mesh.raycast, Mesh.prototype.raycast);
    mesh.material.side = [DoubleSide, BackSide, DoubleSide][i];
    mesh.position.x = i;
    mesh.rotation.set(.3, .4, .2);
    mesh.scale.set(.8, 2, .6);
    mesh.updateMatrixWorld();
    const ray = new Raycaster(new Vector3(i + .1, .2, 2), new Vector3(0, 0, -1));
    assert.equal(compare(mesh, ray), i === 1 ? 1 : 2);
    ray.near = 2;
    assert.equal(compare(mesh, ray), 1);
    ray.far = 2.001;
    assert.equal(compare(mesh, ray), 0);
  }
  const mesh = root.children[0];
  sphere.setDrawRange(15, 6000);
  compare(mesh, new Raycaster(new Vector3(0, 0, 2), new Vector3(0, 0, -1)));
  assert.deepEqual(sphere.drawRange, { start: 15, count: 6000 });
  assert.deepEqual(sphere.groups, []);
});

test('packed interleaved CAD positions and altered vertex or index buffers remain pickable', () => {
  const geometry = new PlaneGeometry(1, 1, 40, 40);
  const source = geometry.attributes.position;
  const data = new InterleavedBuffer(new Int16Array(4 * source.count), 4);
  const position = new InterleavedBufferAttribute(data, 3, 1, true);
  for (let i = 0; i < source.count; i++) position.setXYZ(i, source.getX(i), source.getY(i), 0);
  geometry.setAttribute('position', position);
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  acceleratePicking(mesh);
  const ray = new Raycaster(new Vector3(.001, .42, 1), new Vector3(0, 0, -1));
  assert.equal(compare(mesh, ray), 1);
  // Move a triangle outside the box that originally contained its index range.
  geometry.index.array.copyWithin(35 * 40 * 6, 0, 5 * 40 * 6);
  geometry.index.needsUpdate = true;
  assert.equal(compare(mesh, ray), 2);
  const other = new Mesh(geometry);
  acceleratePicking(other);
  geometry.translate(.25, 0, 0);
  ray.ray.origin.x = .71;
  assert.ok(compare(other, ray) > 0);
});

test('stock tiles, instancing and custom pickers keep their own raycasts', () => {
  const geometry = new SphereGeometry(1, 48, 32);
  const custom = new Mesh(geometry), instances = new InstancedMesh(geometry, custom.material, 2);
  const stock = new Mesh(geometry.clone());
  stock.geometry.stockTiles = [];
  custom.raycast = () => {};
  const root = new Group().add(custom, instances, stock);
  const original = root.children.map(o => o.raycast);
  acceleratePicking(root);
  assert.deepEqual(root.children.map(o => o.raycast), original);
});
