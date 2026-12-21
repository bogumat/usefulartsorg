import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh, Raycaster, Vector3 } from '../rendering/three.js';
import { definitions } from '../../tools/build/definitions.js';
import { makeStock } from '../rendering/stock-mesh.js';

const mill = definitions['sherline-5400'].process;
const lathe = definitions['unimat-3'].process;
const bits = definitions['unimat-3'].slides[0].socket.tools[1].bits;

function shapeFor(stock) {
  const shape = makeStock(stock, bits.length);
  shape.update();
  return shape;
}

// Simulate the actual Three partial uploads, including multiple rig updates
// between renders. Ranges use components (not vertices) for all attributes.
function simulatedGPU(geometry) {
  const buffers = [geometry.index, ...Object.values(geometry.attributes)];
  const copies = buffers.map(a => a.array.slice()), versions = buffers.map(a => a.version);
  return () => buffers.forEach((attribute, i) => {
    const { array, updateRanges, version } = attribute;
    if (version !== versions[i]) {
      if (!updateRanges.length) copies[i].set(array);
      for (const { start, count } of updateRanges) {
        assert.ok(start >= 0 && start+count <= array.length);
        copies[i].set(array.subarray(start,start+count),start);
      }
      attribute.clearUpdateRanges();
      versions[i] = version;
    }
    assert.deepEqual(copies[i], array);
  });
}

function faces(geometry) {
  const index = geometry.index.array, triangles = [];
  const { start, count } = geometry.drawRange;
  for (let i = start; i < start+count; i += 3) {
    triangles.push(index[i]+','+index[i+1]+','+index[i+2]);
  }
  return triangles.sort();
}

function checkBlock(stock, shape) {
  const g = shape.mesh.geometry, reference = shapeFor(stock).mesh.geometry;
  for (const key of Object.keys(g.attributes)) {
    assert.deepEqual(g.attributes[key].array, reference.attributes[key].array, key);
  }
  // The compact index can differ in order after a breakthrough.
  assert.deepEqual(faces(g), faces(reference));
  const seen = new Set(), point = new Vector3();
  for (const tile of g.stockTiles) tile.forEachTriangle((a,b,c,id) => {
    assert.ok(!seen.has(id));
    seen.add(id);
    assert.deepEqual([a,b,c], [...g.index.array.subarray(3*id,3*id+3)]);
    for (const i of [a,b,c]) assert.ok(tile.bounds.containsPoint(point.fromBufferAttribute(g.attributes.position,i)));
  });
  assert.equal(seen.size, g.drawRange.count/3);
}

test('mill uploads only the touched rows and shading halo and keeps independent tile versions', () => {
  const stock = new mill.stock(mill.blank), shape = shapeFor(stock);
  const g = shape.mesh.geometry, render = simulatedGPU(g);
  const before = g.stockTiles.map(t => t.version);
  const cutter = mill.tools[0], indexVersion = g.index.version;
  for (const x of [1, 1.2, 1.4]) stock.cut({x, y:11, z:2}, cutter);
  shape.update();
  assert.equal(g.index.version, indexVersion);
  const dirty = g.stockTiles.filter((t,i) => t.version !== before[i]);
  assert.ok(dirty.length > 0 && dirty.length < g.stockTiles.length/10);
  for (const attr of Object.values(g.attributes)) {
    const count = attr.updateRanges.reduce((sum,range) => sum+range.count, 0);
    assert.ok(count > 0 && count < attr.array.length/20);
  }
  stock.cut({x:4,y:10,z:2}, cutter);
  shape.update();
  render();
  const reference = shapeFor(stock).mesh.geometry;
  for (const key of Object.keys(g.attributes)) assert.deepEqual(g.attributes[key].array, reference.attributes[key].array);
});

test('mill handles perimeter cuts, through holes, second-face cuts, undo and reset', () => {
  const stock = new mill.stock(mill.blank, 42, 29), shape = shapeFor(stock);
  const g = shape.mesh.geometry, cutter = mill.tools[0], render = simulatedGPU(g);
  const update = () => { shape.update(); render(); checkBlock(stock,shape); };
  const cut = (x,y,z) => { stock.endPass(); stock.cut({x,y,z},cutter); };
  cut(-42,8,-26);
  cut(0,7,-9);
  update();
  stock.remount(false);
  update();
  const before = g.drawRange.count;
  cut(0,2,9);
  update();
  assert.ok(g.drawRange.count < before);
  const indexVersion = g.index.version;
  cut(9,9,8);
  update();
  assert.equal(g.index.version,indexVersion);
  cut(40,0,20);
  update();
  stock.undo();
  cut(26,9,0);
  update();
  stock.remount(true);
  update();
  assert.equal(g.drawRange.count,before);
});

test('lathe updates the affected rings, keeps bore faces separate and restores a parted end', () => {
  const stock = new lathe.stock(lathe.blank), shape = shapeFor(stock);
  const g = shape.mesh.geometry, render = simulatedGPU(g);
  const check = () => {
    render();
    const reference = shapeFor(stock).mesh.geometry;
    assert.equal(g.drawRange.count, reference.drawRange.count);
    for (const key of Object.keys(g.attributes)) {
      const actual = g.attributes[key], expected = reference.attributes[key];
      for (let i = 0; i < g.drawRange.count; i++) {
        const v = g.index.array[i]*3;
        if (actual.array[v] !== expected.array[v] || actual.array[v+1] !== expected.array[v+1] ||
          actual.array[v+2] !== expected.array[v+2]) assert.fail(key+' at '+v);
      }
    }
  };
  stock.cut({x:38,y:8,z:0},lathe.tools[1]);
  shape.update();
  assert.ok(g.attributes.position.updateRanges[0].count < g.attributes.position.array.length/10);
  check();
  const before = g.stockTiles.map(t => t.version);
  stock.drill(12,bits[1]);
  stock.drill(6,bits[6]);
  shape.update();
  assert.deepEqual(g.stockTiles.filter((t,i) => t.version !== before[i]), [g.stockTiles.at(-1)]);
  check();
  stock.remount(false);
  shape.update();
  check();
  stock.cut({x:59,y:0,z:0},lathe.tools[3]);
  shape.update();
  assert.ok(stock.parted);
  check();
  stock.undo();
  shape.update();
  check();
});

test('detached pieces keep their tight inspection sphere and undo restores the full envelope', () => {
  for (const process of [mill, lathe]) {
    const stock = new process.stock(process.blank);
    const height = process === mill ? 4 : 3;
    stock.field.fill(height);
    const g = shapeFor(stock).mesh.geometry;
    const sphere = g.boundingSphere.clone();
    g.computeBoundingSphere();
    assert.deepEqual(sphere, g.boundingSphere);
    if (process === mill) assert.equal(sphere.center.y, height/2);
  }
  const bar = new lathe.stock(lathe.blank);
  bar.cut({x:31,y:0,z:0},lathe.tools[3]);
  const shape = shapeFor(bar), g = shape.mesh.geometry;
  const end = new Vector3(lathe.blank.length,11,0);
  assert.ok(!g.boundingSphere.containsPoint(end));
  bar.undo();
  shape.update();
  assert.ok(g.boundingSphere.containsPoint(end));
});

test('stock picking agrees with direct Three raycasts across hole, sidewall, bore and tile seams', () => {
  function compare(mesh, origins, target) {
    mesh.position.set(.1,.2,-.3);
    mesh.rotation.set(.12,-.45,.17);
    mesh.scale.set(.001,.001,.001);
    mesh.updateMatrixWorld(true);
    for (const origin of origins) {
      const start = mesh.localToWorld(new Vector3(...origin));
      const direction = mesh.localToWorld(new Vector3(...target)).sub(start).normalize();
      for (const [near,far] of [[0,Infinity],[.045,.091]]) {
        const ray = new Raycaster(start,direction,near,far);
        const test = [], direct = [];
        mesh.raycast(ray,test);
        Mesh.prototype.raycast.call(mesh,ray,direct);
        assert.deepEqual(test, direct);
      }
    }
  }
  const stock = new mill.stock(mill.blank, 67, 44), block = shapeFor(stock);
  stock.cut({x:0,y:0,z:0},mill.tools[0]);
  block.update();
  compare(block.mesh, [[0,70,0],[60,6,0],[-34,-60,20],[0,4,-65]], [0,6,0]);
  const shaft = new lathe.stock(lathe.blank, 92), bar = shapeFor(shaft);
  shaft.drill(10,bits[4]);
  bar.update();
  compare(bar.mesh, [[130,0,0],[90,55,10],[-1,0,0]], [42,0,0]);
  shaft.cut({x:45,y:0,z:0},lathe.tools[3]);
  bar.update();
  compare(bar.mesh, [[104,0,0],[92,-23,10]], [41,0,0]);
});
