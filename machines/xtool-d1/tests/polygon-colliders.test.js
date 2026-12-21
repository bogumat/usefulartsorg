import test from 'node:test';
import assert from 'node:assert/strict';
import { contour } from '../../../engine/processes/laser/contours.js';
import spec from '../simulation/definition.js';
import { Laser } from '../simulation/mechanics.js';
import { solid } from '../simulation/stock.js';

async function release(points) {
  const machine = new Laser(spec);
  const { parts, sheet } = machine;
  const cut = contour(points);
  assert.ok(cut);
  sheet.contours.push({ ...cut, complete:true });
  machine.releaseCuts(sheet);
  await parts.ready;
  parts.advance(machine,1/60);
  const [part] = parts.items;
  const [x,y,z] = part.position;
  const hit = (u,v) => parts.intersectsBox(part,[x+u,y+sheet.height/2,z+v],[.02,.02,.02]);

  // Compare the collision primitives to the actual blank mesh, with its
  // kerf-expanded opening, in the registered release pose.
  const { geometry } = solid(sheet,machine.settings,[],'surround',[cut]);
  const positions = geometry.attributes.position;
  const surround = new parts.R.TriMesh(positions.array.map(x=>x/10),
    Uint32Array.from({length:positions.count},(_,i)=>i));
  const origin = { x:sheet.position[0]/10, y:spec.laser.bed/10, z:(sheet.position[1]+spec.laser.centreZ)/10 };
  for (let i=0; i<part.body.numColliders(); i++)
    assert.equal(part.body.collider(i).intersectsShape(surround,origin,{x:0,y:0,z:0,w:1}),false);
  return { body:part.body, hit };
}

test('D1 · a convex cutout has one kerf-inset prism and clears its angled wall', async () => {
  const { body, hit } = await release([[-4,3],[16,3],[-4,23],[-4,3]]);
  assert.equal(body.numColliders(),1);
  assert.ok(hit(-1,-1));
  assert.ok(!hit(0,0) && !hit(7,7));
});

test('D1 · concave parts leave the notch open with either contour winding', async () => {
  const outline = [[-10,-10],[10,-10],[10,-3],[-3,-3],[-3,10],[-10,10],[-10,-10]];
  for (const path of [outline,outline.slice().reverse()]) {
    const { body, hit } = await release(path);
    assert.ok(body.numColliders()>1);
    assert.ok(hit(-7,8) && hit(8,-7));
    assert.equal(hit(-1,-1),false);
  }
});

test('D1 · intricate profiles bound the number of active contact shapes', async () => {
  const star = Array.from({length:128},(_,i)=>{
    const r = i%2 ? 19 : 30, angle = Math.PI*i/64;
    return [r*Math.cos(angle),r*Math.sin(angle)];
  });
  const { body, hit } = await release([...star,star[0]]);
  assert.ok(body.numColliders() <= 64);
  assert.ok(hit(0,0));
});

test('D1 · a densely sampled convex path keeps its mass and fits the opening', async () => {
  const circle = Array.from({length:256},(_,i)=>{
    const angle = Math.PI*i/128;
    return [50*Math.cos(angle),50*Math.sin(angle)];
  });
  const { body, hit } = await release([...circle,circle[0]]);
  assert.equal(body.numColliders(),1);
  assert.ok(hit(0,0) && hit(49,0));
  assert.ok(body.mass()>77 && body.mass()<79); // 100 mm diameter × 10 mm, in cm³
});
