import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader, MeshoptDecoder, Raycaster, Vector3 } from '../../../engine/rendering/three.js';
import { sceneContacts } from '../../../engine/physics/scene-contacts.js';
import { configureBed } from '../simulation/bindings.js';
import spec from '../simulation/definition.js';
import { Laser } from '../simulation/mechanics.js';
import { panel } from '../simulation/routes.js';

const file=await readFile(new URL('../assets/model.glb',import.meta.url));
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const {scene}=await loader.parseAsync(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'');
const near=(a,b,eps=.1)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b);

function fixture(t) {
  const laser=new Laser(spec), {parts}=laser;
  const model=scene.clone(), base=model.getObjectByName(spec.base), bed=base.getObjectByName('Honeycomb');
  for(const child of base.children) child.visible=child===bed;
  configureBed(bed);
  const prepare=()=>model.updateMatrixWorld(true);
  prepare();
  parts.createScene=()=>sceneContacts(model,base,parts,prepare);
  t.after(()=>parts.world?.free());
  // LooseParts caps frame deltas and advances unheld bodies in slow motion.
  // Wait for actual solver sleep, including any bounce after a release.
  async function settle() {
    await parts.ready;
    assert.ok(parts.R,parts.failure?.message);
    for(let i=0;i<240 && parts.active;i++) laser.advance(1/60);
    assert.ok(parts.scene);
    assert.ok(parts.items.every(p=>p.body.isSleeping()));
    assert.equal(parts.active,false);
  }
  return {laser,parts,bed,settle};
}

test('D1 · tiny cutouts rest at the foil height across open cells and webs on a single bed collider',async t=>{
  const {parts,bed,settle}=fixture(t);
  const pitch=11.36;
  const surface=x=>new Raycaster(new Vector3(x/1000,.05,panel.z/1000),new Vector3(0,-1,0))
    .intersectObject(bed)[0].point.y*1000;
  // Picking and lighting must still see the real holes between webs.
  assert.ok(surface(0)<2);
  near(surface(pitch/2),panel.top);
  bed.traverseVisible(mesh=>{ if(mesh.isMesh) assert.equal(mesh.userData.noContact,true); });

  const drops=[
    [0,panel.z,3], [pitch/2,panel.z,3], [pitch,panel.z,3], [pitch*2.5,panel.z,5],
    [-155,-134,8], [185,117,40], [panel.side/2+30,panel.z,8],
  ];
  for(const [x,z,size] of drops) {
    const stock={spec:{length:size,width:size,height:3},laser:{disc:true},bands:[size/2]};
    parts.create(stock,[x,panel.top+25,z],{x:0,y:0,z:0,w:1});
  }
  await settle();
  const {R,world}=parts, boxes=[];
  world.forEachCollider(c=>{
    assert.notEqual(c.shapeType(),R.ShapeType.TriMesh);
    if(c.shapeType()===R.ShapeType.Cuboid) boxes.push(c);
  });
  assert.equal(boxes.length,2,'one workbench and one honeycomb support');
  const support=boxes.find(c=>c.translation().y>0);
  assert.ok(support.parent().isFixed());
  const centre=support.translation(), half=support.halfExtents();
  near(centre.x*10,0);
  near(centre.z*10,panel.z);
  near((centre.y+half.y)*10,panel.top);
  near(half.x*20,panel.side);
  near(half.z*20,panel.side);
  for(const [i,part] of parts.items.entries()) {
    const [x,z]=drops[i];
    near(part.position[0],x,1);
    near(part.position[2],z,1);
    near(part.position[1],x>panel.side/2?0:panel.top,.2);
  }
});

test('D1 · lift a released disc, drag it over the cells and let it settle flat again',async t=>{
  const {laser,parts,settle}=fixture(t);
  laser.settings.mode='Cut';
  laser.settings.size=140;
  laser.toggle();
  laser.advance(laser.program.duration+1);
  assert.equal(parts.items.length,1);
  await settle();
  const [disc]=parts.items, {height}=disc.stock.spec, [x,y,z]=disc.position;
  near(y,panel.top);
  assert.ok(parts.grab(disc,[0,height,0],[x,y+height,z],35));
  for(let i=0;i<18;i++) laser.advance(1/60);
  near(disc.position[1],y+35,1);
  parts.moveGrip([130,y+height+35,-95]);
  for(let i=0;i<60;i++) laser.advance(1/60);
  near(disc.position[0],130,2);
  near(disc.position[2],-95,2);
  near(disc.position[1],y+35,1);
  parts.drop();
  await settle();
  near(disc.position[0],130,4);
  near(disc.position[2],-95,4);
  near(disc.position[1],panel.top,1);
  assert.ok(Math.hypot(disc.rotation.x,disc.rotation.z)<.015);
  assert.deepEqual(disc.velocity,[0,0,0]);
});
