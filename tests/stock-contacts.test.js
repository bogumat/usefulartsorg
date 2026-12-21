import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import { Group } from '../engine/rendering/three.js';
import { definitions } from '../tools/build/definitions.js';
import { Machine } from '../engine/mechanics/machine.js';
import { sceneContacts } from '../engine/physics/scene-contacts.js';
import { makeStock } from '../engine/rendering/stock-mesh.js';

await R.init();
const mill = definitions['sherline-5400'].process;
const lathe = definitions['unimat-3'].process;
const near = (actual, expected, tolerance = .02) =>
  assert.ok(Math.abs(actual-expected) < tolerance, actual+' vs '+expected);

// Use a small loose piece to select the contact region. Probe the actual
// Rapier colliders in millimetres, independently of the Three.js picker.
function fixture(t, process, position) {
  const stock = new process.stock(process.blank);
  const { mesh, update } = makeStock(stock);
  const base = new Group();
  base.add(mesh);
  mesh.scale.setScalar(.001);
  const world = new R.World({ x:0,y:0,z:0 });
  t.after(() => world.free());
  world.timestep = 1/240;
  const items = [{ stock:{ spec:{ length:4, width:4, height:3 } }, position, velocity:[0,0,0] }];
  const contacts = sceneContacts(base,base,{ R, world, items },() => {
    update();
    base.updateMatrixWorld(true);
  });
  function tick(fraction = 1) {
    contacts.step(fraction);
    world.step();
  }
  function sync() {
    contacts.sync(1/240);
    tick();
  }
  function height(x,z) {
    const hit = world.castRay(new R.Ray({x:x/10,y:3,z:z/10},{x:0,y:-1,z:0}),6,false);
    return hit && 30-10*hit.toi;
  }
  function colliders() {
    const result = [];
    world.forEachCollider(c => result.push(c));
    return result;
  }
  return { stock, mesh, world, contacts, sync, tick, height, colliders };
}

test('mill contacts refresh only nearby cut tiles and restore the exact through-hole on approach', t => {
  const point = [0,14,0];
  const { stock, sync, height, colliders } = fixture(t,mill,point);
  const tool = mill.tools[0];
  sync();
  const initial = colliders();
  assert.ok(initial.length > 1);
  near(height(.1,.2),14);
  stock.cut({x:0,y:9,z:0},tool);
  sync();
  near(height(.1,.2),9);
  near(height(4.1,.2),14);
  const retained = initial.filter(c => c.isValid());
  assert.ok(retained.length > 0 && retained.length < initial.length);
  const after = colliders();
  stock.endPass();
  stock.cut({x:32,y:0,z:0},tool);
  sync();
  assert.ok(after.every(c => c.isValid()));
  assert.equal(colliders().length,after.length);
  point[0] = 32;
  sync();
  assert.equal(height(32.1,.2),null);
  near(height(36.1,.2),14);
  stock.undo();
  sync();
  near(height(32.1,.2),14);
});

test('stock crossing a piece activates the swept tiles even with both endpoints out of reach', t => {
  const { stock, mesh, contacts, sync, tick, height, colliders } = fixture(t,mill,[0,14,0]);
  mesh.position.x = -.085;
  sync();
  assert.equal(colliders().length,0);
  mesh.position.x = .085;
  stock.cut({x:0,y:7,z:0},mill.tools[0]);
  assert.equal(contacts.sync(2/240),1);
  tick(.5);
  near(height(.1,.2),7);
  near(height(4.1,.2),14);
  tick(1);
  assert.equal(height(.1,.2),null);
  mesh.visible = false;
  sync();
  assert.equal(colliders().length,0);
});

test('a sleeping piece rides a moving tile boundary and falls when the support is cut through', async t => {
  const machine = new Machine(definitions['sherline-5400']);
  const { parts, stock } = machine;
  const { mesh, update } = makeStock(stock);
  const base = new Group();
  mesh.scale.setScalar(.001);
  mesh.position.y = .02;
  base.add(mesh);
  parts.createScene = () => sceneContacts(base,base,parts,() => {
    update();
    base.updateMatrixWorld(true);
  });
  // The neighbouring 4 mm tiles meet at X = Z = 2 mm.
  parts.create(new mill.stock({ ...mill.blank, length:3, width:3, height:3 }),
    [2,40,2],{ x:0,y:0,z:0,w:1 });
  await parts.ready;
  t.after(() => parts.world?.free());
  const [piece] = parts.items;
  function settle() {
    for (let i=0; i<180; i++) {
      parts.advance(machine,1/60);
      if (!parts.active) return;
    }
    assert.fail('Loose piece failed to settle');
  }
  settle();
  near(piece.position[1],34,.15);
  for (let i=0; i<20; i++) {
    mesh.position.y += .00025;
    parts.advance(machine,1/60);
  }
  settle();
  near(piece.position[1],39,.15);
  stock.cut({x:2,y:0,z:2},mill.tools.find(tool => tool.radius === 4 && tool.shape === 'flat'));
  settle();
  near(piece.position[1],0,.15);
});

test('rotating bar contacts follow grooves, drilled bores, parting and undo', t => {
  const { stock, mesh, world, sync, height } = fixture(t,lathe,[68,8,0]);
  // A ray 0.5 mm off the spindle axis should strike the conical drill tip.
  const end = () => 100-10*world.castRay(new R.Ray({x:10,y:.05,z:0},{x:-1,y:0,z:0}),12,false).toi;
  sync();
  near(height(68.01,.01),11);
  near(end(),82);
  stock.drill(8,{ radius:2, point:1, depth:10 });
  sync();
  near(end(),74.25);
  stock.cut({x:68,y:7,z:0},lathe.tools[1]);
  mesh.rotation.x = .33;
  sync();
  near(height(68.01,.01),7);
  near(height(71.01,.01),11);
  stock.endPass();
  stock.cut({x:62,y:0,z:0},lathe.tools[3]);
  sync();
  assert.equal(height(68.01,.01),null);
  near(height(61.01,.01),11);
  stock.undo();
  sync();
  near(height(68.01,.01),7);
  near(end(),74.25);
});
