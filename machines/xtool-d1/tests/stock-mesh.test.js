import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, MeshStandardMaterial, Raycaster, Vector3 } from '../../../engine/rendering/three.js';
import { insetPolygon } from '../../../engine/processes/laser/kerf.js';
import spec from '../simulation/definition.js';
import { media } from '../simulation/mechanics.js';
import { bindSheet, looseLaserPart, solid } from '../simulation/stock.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' vs '+b);
const points=[[-20,-15],[20,-15],[20,0],[0,0],[0,15],[-20,15],[-20,-15]];
const piece={offset:[40,10],size:50,points};
const hit=(mesh,x,z)=>new Raycaster(new Vector3(x,50,z),new Vector3(0,-1,0)).intersectObject(mesh,false)[0];

test('D1 · concave cut and surround preserve the kerf, wood grain and charred sides in either winding',()=>{
  const materials=Array.from({length:4},()=>new MeshStandardMaterial());
  for(const material of ['cork','ply']) for(const path of [points,points.slice().reverse()]) {
    const sheet={material,height:6}, cut={...piece,points:path};
    const circle={offset:[-32,5],size:24};
    const part=solid(sheet,cut,materials,'disc');
    const board=solid(sheet,cut,materials,'surround',[cut,circle]);
    const inside=hit(part,-8,7);
    near(inside.uv.x,.5+(40-8)/media[material].length);
    near(inside.uv.y,.5-(10+7)/media[material].width);
    assert.ok(!hit(board,32,17) && !hit(board,-32,5));
    assert.ok(!hit(part,8,7) && hit(board,48,17), 'the concave notch stays in the sheet');
    for(const x of [19.9,20.1]) assert.ok(!hit(part,x,-5) && !hit(board,x+40,5));
    assert.ok(hit(part,19.85,-5) && hit(board,60.15,5));
    const ray=new Raycaster(new Vector3(40,3,5),new Vector3(1,0,0));
    const wall=ray.intersectObject(board)[0];
    assert.equal(wall.face.materialIndex,3);
    near(wall.point.x,60.125);
    near(wall.face.normal.x,-1);
    for(const mesh of [part,board]) assert.ok(mesh.geometry.attributes.uv.array.every(Number.isFinite));
  }
});

test('D1 · offset corners stay closed and bounded at sharp tips and short edges',()=>{
  const sharp=[[0,0],[100,0],[0,1],[0,.99],[0,0]];
  for(const distance of [.125,-.125]) {
    const shifted=insetPolygon(sharp,distance);
    assert.deepEqual(shifted[0],shifted.at(-1));
    assert.equal(shifted.length,sharp.length);
    shifted.forEach(([x,y],i)=>assert.ok(Math.hypot(x-sharp[i][0],y-sharp[i][1])<=.25001));
    assert.ok(shifted[2][1]>shifted[3][1]);
  }
});

// Supply cached grain and record canvas stroke widths. Mesh generation,
// the burn replay and ray intersections all use the real renderer code.
function canvases(t) {
  const widths=[], previous=globalThis.document;
  globalThis.document={createElement:()=>({
    getContext:()=>({
      scale(){}, translate(){}, putImageData(){}, drawImage(){}, fillRect(){},
      createRadialGradient:()=>({addColorStop(){}}), beginPath(){}, moveTo(){}, lineTo(){},
      stroke(){widths.push(this.lineWidth);},
    }),
  })};
  t.after(()=>{
    if(previous===undefined) delete globalThis.document;
    else globalThis.document=previous;
  });
  return {grains:new Map([['ply',{}]]),widths};
}

test('D1 · independent kerf floors open on both faces and releasing the part leaves its exact hole',t=>{
  const {grains}=canvases(t);
  const cut={...piece,depth:[2,6,0,6,3,0],version:1};
  const sheet={material:'ply',height:6,position:[0,0],history:[],contours:[cut]};
  const machine={sheets:[sheet],spec:{laser:{bed:0,centreZ:0}},settings:{offset:[0,0]}};
  const binding=bindSheet(new Group(),machine,new Map(),grains);
  binding.update();
  const [board,part,channel]=binding.partMesh(sheet).children;
  near(hit(channel,40,-5).point.y,4);
  near(hit(channel,50,10).point.y,6);
  near(hit(channel,30,25).point.y,3);
  assert.ok(!hit(channel,60,5) && !hit(channel,40,15));
  const upwards=x=>new Raycaster(new Vector3(x,-1,5),new Vector3(0,1,0)).intersectObject(channel.children[0]);
  assert.ok(upwards(20).length && !upwards(60).length);
  cut.depth.fill(6);
  cut.version++;
  binding.update();
  assert.ok(!channel.visible && part.visible);
  cut.removed=true;
  binding.update();
  assert.ok(!part.visible && !hit(board,32,17));
  const loose=looseLaserPart({laser:{...sheet,settings:piece,disc:true}},grains);
  assert.ok(hit(loose,-8,7) && !hit(loose,8,7));
  assert.deepEqual(loose.geometry.attributes.position.array,part.geometry.attributes.position.array);
  assert.deepEqual(loose.geometry.attributes.uv.array,part.geometry.attributes.uv.array);
});

test('D1 · two disjoint vector cutouts retain their separate holes and loose shapes after reload',t=>{
  const {grains}=canvases(t);
  const laser=new spec.Model(spec);
  laser.load('ply',3);
  const paths=[points.map(([x,y])=>[x+40,y+10]),[[-60,-25],[-20,5],[-40,-25],[-60,-25]]];
  laser.settings.custom=paths.map(path=>path.map(([x,y])=>[x/80,y/80]));
  laser.settings.size=160;
  laser.settings.mode='Cut';
  laser.aim([0,0]);
  laser.toggle();
  laser.advance(laser.program.duration+1);
  const restored=new spec.Model(spec);
  restored.restore(JSON.parse(JSON.stringify(laser.snapshot())));
  const sheets=bindSheet(new Group(),restored,new Map(),grains);
  sheets.update();
  const [board,...cuts]=sheets.partMesh(restored.sheet).children;
  assert.equal(cuts.length,4);
  assert.ok(cuts.every(mesh=>!mesh.visible));
  assert.ok(!hit(board,32,17) && !hit(board,-40,-15) && hit(board,0,0));
  const loose=restored.parts.items.map(p=>looseLaserPart(p.stock,grains));
  assert.equal(loose.length,2);
  assert.ok(hit(loose[0],-8,7) && !hit(loose[0],8,7));
  assert.ok(hit(loose[1],0,-5) && !hit(loose[1],-15,10));
});

test('D1 · contiguous G-code marks use the power and feed of each stroke during replay',t=>{
  const {grains,widths}=canvases(t);
  const settings={offset:[0,0],air:true,lift:0,mark:{power:10,speed:12000},gcode:{strokes:[
    {points:[[0,0],[10,0]],power:10,speed:12000},
    {points:[[10,0],[20,0]],power:50,speed:12000},
    {points:[[20,0],[30,0]],power:50,speed:300},
  ]}};
  const history=[{settings,start:[0,0],elapsed:10}];
  looseLaserPart({laser:{material:'ply',height:6,settings,history}},grains);
  assert.equal(widths.length,6); // Each stroke has a scorched border and a core.
  assert.ok(widths[1]<widths[3] && widths[3]<widths[5]);
});
