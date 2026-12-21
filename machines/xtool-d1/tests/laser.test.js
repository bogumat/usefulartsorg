import { modelPath } from '../../../tools/build/catalogue.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader, MeshoptDecoder, Vector3 } from '../../../engine/rendering/three.js';
import { definitions } from '../../../tools/build/definitions.js';
import { machines } from '../../../tools/build/catalogue.js';
import { Laser, media, penetration, heatLoad, scorching } from '../simulation/mechanics.js';
import { artwork, layout, plan } from '../../../engine/processes/laser/laser-paths.js';
import { solid } from '../simulation/stock.js';
import { services } from '../simulation/routes.js';
import { restoreSession, saveSession } from '../../../website/workshop/session.js';

const id='xtool-d1',spec=definitions[id];
const near=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b);
const make=()=>new Laser(spec);
const complete=m=>{m.toggle();m.advance(m.program.duration+1);assert.ok(m.done);};

test('D1 · the packed machine has distinct axis, focus, power and air assemblies',async()=>{
  assert.ok(machines.some(m=>m.id===id));
  const file=await readFile(modelPath(id));
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const {scene}=await loader.parseAsync(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'');
  const node=name=>scene.getObjectByName(name);
  const base=node(spec.base);
  for(const name of ['StartButton','PowerSwitch','Honeycomb','ParkedLeads','LaserY']) assert.equal(node(name).parent,base);
  assert.equal(node('LaserX').parent,node('LaserY'));
  assert.equal(node('Diode40W').parent,node('LaserX'));
  assert.equal(node('FocusLock').parent,node('LaserX'));
  assert.equal(node('RearPlate').parent,node('Diode40W'));
  assert.equal(node('FocusArm').parent,node('RearPlate'));
  const m=make();
  const p=node('Diode40W').getWorldPosition(new Vector3()).multiplyScalar(1000);
  near(p.x,m.park[0],.1);
  near(p.z,m.park[1]+spec.laser.centreZ,.1);
  near(p.y,m.foot,.1);
  for(const x of [-215,215]) for(const z of [-155,193]) {
    const [wire,hose]=services(x,z,m.foot);
    assert.equal(hose.at(-1)[0],x-11);
    assert.equal(wire.at(-1)[2],z-36);
  }
});

test('D1 · axis travel stays inside the 430 × 348 mm working area',()=>{
  const m=make();
  m.jog('X',1);m.advance(.1); near(m.axes.X.position,225);
  m.command('Y',-100);m.advance(2); near(m.axes.Y.position,0);
  m.move('X',501);m.move('Y',450);
  assert.deepEqual(m.position,[215,174]);
  assert.deepEqual(m.pointer,[215,195]);
  assert.equal(m.fits([20,20]),false);
  m.aim([10,10]);
  assert.deepEqual(m.origin,[10,10]);
  m.toggleFocus();m.advance(.5);m.toggle();
  assert.equal(m.running,false);
  assert.equal(m.arm,1);
  m.move('X',0);
  near(m.axes.X.position,225);
  m.toggleFocus();m.advance(.5);
  assert.equal(m.arm,0);
});

test('D1 · separate paths get unpowered travel and every sample fits the blank',()=>{
  const m=make();
  for(const design of Object.keys(artwork)) {
    const s={...m.settings,design,mode:'Both'};
    for(const path of layout(s).marks) for(const [x,y] of path) assert.ok(Math.hypot(x,y)<s.size/2);
    const p=plan(s,m.position,m.park,240);
    assert.equal(p.segments[0].op,'travel');
    assert.equal(p.segments.at(-1).op,'park');
    assert.ok(p.segments.some(l=>l.op==='mark'));
    assert.equal(p.segments.filter(l=>l.op==='cut').length,512*s.cut.passes);
    assert.ok(p.segments.every(l=>l.time<l.until));
    assert.ok(p.segments.filter(l=>l.op==='travel').length>2);
  }
});

test('D1 · framing, pause and a physical power-off stop exposure',()=>{
  const m=make();
  m.toggle(true);
  assert.ok(m.program.segments.every(l=>['frame','travel'].includes(l.op)));
  m.advance(1);
  assert.equal(m.firing,false);
  m.advance(10);
  assert.equal(m.locked,false);
  assert.equal(m.smoke,0);
  m.toggle();
  m.advance(m.current.until+.01);
  assert.ok(m.firing);
  const pose=m.position,time=m.elapsed;
  m.toggle();m.advance(2);
  assert.equal(m.elapsed,time);
  m.toggle();assert.ok(m.firing);
  m.switchPower();m.toggle();m.advance(5);
  assert.deepEqual(m.position,pose);
  assert.equal(m.locked,false);
  assert.equal(m.sheet.history[0].elapsed,time);
  assert.equal(m.firing,false);
  assert.equal(m.smoke,0);
  m.switchPower();
  assert.ok(!m.running);
});

test('D1 · wood endpoints, cork proxy and physical ceilings',()=>{
  const depth=(id,speed,n,power=100)=>penetration(id,{power,speed},n);
  near(depth('pine',700,4),10);
  near(depth('pine',300,2.5),17);
  near(depth('pine',600,4.5),17);
  near(depth('ply',300,6),18);
  near(depth('cork',1800,3,40),1.5);
  for(const [id,{limit}] of Object.entries(media)) {
    near(depth(id,300,1000),limit);
    near(depth(id,300,5,0),0);
    assert.ok(depth(id,700,1)<depth(id,600,1));
    assert.ok(depth(id,700,1,70)<depth(id,700,1));
    assert.ok(depth(id,700,1)*2>depth(id,700,2));
    assert.ok(penetration(id,{power:100,speed:700},1,false,3)<depth(id,700,1));
  }
});

test('D1 · charring responds to heat per unit length independently of penetration',()=>{
  const m=make();
  for(const id of Object.keys(media)) {
    m.load(id);
    const s=m.settings;
    const heat=()=>heatLoad(id,s,'mark');
    assert.equal(heat(),1);
    assert.equal(scorching(heat()),0);
    s.mark.power*=2;
    near(heat(),2);
    assert.ok(scorching(heat())>0);
    s.mark.speed*=2;
    near(heat(),1);
    s.mark.passes=2;
    assert.ok(heat()>1);
    const earlier=heat();
    s.air=false;
    assert.ok(heat()>earlier);
    s.air=true;
    s.lift=4;
    assert.ok(heat()<1);
  }
});

test('D1 · untouched, partial and engraved pieces can all be inspected in place',()=>{
  const m=make();
  assert.equal(m.onBed.stock.spec.length,190);
  m.toggle();m.advance(4);m.stop();
  const at=m.elapsed;
  assert.equal(m.onBed.live,true);
  assert.equal(m.take(),undefined);
  assert.ok(m.elapsed===at && !m.firing);
  complete(m);
  assert.equal(m.onBed.live,true);
  assert.equal(m.through,false);
  const piece=m.take();
  assert.equal(m.onBed,null);
  assert.equal(piece.stock.bands[0],95);
  assert.equal(m.take(),undefined);
  m.load('pine');
  assert.equal(m.parts.items.length,1);
  assert.equal(piece.stock.laser.material,'cork');
  assert.equal(piece.stock.laser.settings.mark.power,19);
  assert.equal(m.settings.mark.power,25);
});

test('D1 · a blind groove leaves the board intact, a full-depth contour releases a disc',async()=>{
  const m=make();
  m.load('pine');
  m.settings.mode='Cut';
  m.settings.cut.passes=3;
  complete(m);
  assert.ok(!m.through);
  assert.equal(m.parts.items.length,0);
  const board=m.take();
  assert.equal(board.stock.spec.length,320);
  m.load('pine');
  m.settings.cut.passes=4;
  m.settings.mode='Both';
  m.aim([40,0]);
  m.toggle();
  const last=m.program.segments.filter(l=>l.op==='cut').at(-1);
  m.advance(last.until-.0001);
  assert.ok(!m.through);
  assert.equal(m.take(),undefined);
  m.advance(.0002);
  assert.ok(m.through && m.running);
  assert.deepEqual(m.parts.items,[board],'release waits for the job to end');
  m.advance(2);
  assert.ok(m.through);
  assert.equal(m.take(),undefined);
  assert.equal(m.parts.items.length,2);
  const disc=m.parts.items[1];
  assert.deepEqual(disc.position,[40,spec.laser.bed+.04,spec.laser.centreZ]);
  assert.equal(disc.stock.spec.length,m.settings.size-.25);
  assert.deepEqual(disc.stock.laser.settings.offset,[40,0]);
  assert.equal(m.onBed.stock.spec.label,'Offcut');
  await m.parts.ready;
  for(let i=0;i<120;i++) m.advance(1/60);
  assert.ok(disc.body && Math.abs(disc.position[1]-spec.laser.bed)<.1);
});

test('D1 · session restore retains the exact job cursor, setup and loose parts with the laser off',()=>{
  const m=make();
  m.settings.mark.power=78;
  complete(m);m.take();
  m.load('ply',18);
  m.toggleClamp();m.setPlate(4);m.toggleClamp();
  m.settings.mode='Both';
  m.settings.cut.passes=6;
  m.toggle();m.advance(50);
  const memory=new Map();
  globalThis.sessionStorage={getItem:key=>memory.get(key),setItem:(key,x)=>memory.set(key,x)};
  try {
    saveSession(id,m);
    const loaded=restoreSession(id,spec);
    assert.ok(!loaded.firing && !loaded.running);
    assert.deepEqual(loaded.position,m.position);
    assert.deepEqual(loaded.current,m.current);
    assert.equal(loaded.parts.items[0].stock.laser.settings.mark.power,78);
    loaded.timeScale=100;
    loaded.toggle();loaded.advance(10);
    assert.ok(loaded.through);
    assert.deepEqual(loaded.position,[0,-21]);
  } finally {delete globalThis.sessionStorage;}
});

test('D1 · manual height is constrained by the gauge and the clamp',()=>{
  const m=make();
  m.setLift(4);
  assert.equal(m.settings.lift,0);
  const depth=m.estimate('mark');
  m.toggleFocus();m.advance(.4);
  m.toggleClamp();m.setLift(4);
  assert.ok(m.estimate('mark')<depth);
  m.toggle();assert.equal(m.running,false);
  m.setLift(-3);
  near(m.foot,m.surface+5);
  m.toggleClamp();
  m.toggle();assert.equal(m.running,false);
  m.toggleFocus();m.advance(.4);
  assert.equal(m.ready,true);
});

test('D1 · the red cross frames exactly where the beam cuts in all nine alignments',()=>{
  const m=make();
  m.settings.custom=[[[-1,-.2],[1,-.2],[1,.2],[-1,.2],[-1,-.2]]];
  m.settings.size=60;
  for(const [v,y] of [['Top',-6],['Middle',0],['Bottom',6]]) {
    for(const [h,x] of [['left',-30],['centre',0],['right',30]]) {
      m.anchor=x||y?v+' '+h:'Centre';
      m.aim([20,-10]);
      assert.deepEqual(m.position,[20,-31]);
      assert.deepEqual(m.origin,[20-x,-10-y]);
      m.toggle(true);
      const box=m.program.segments.filter(l=>l.op==='frame').map(l=>[l.u,l.v+21]);
      m.advance(10);
      assert.equal(m.sheet.history.length,0);
      m.toggle();
      const trace=m.program.segments.filter(l=>l.op==='mark').map(l=>[l.u,l.v]);
      assert.deepEqual(trace,box);
      m.endJob();
    }
  }
  m.alignment=false;m.spot=true;m.anchor='Top right';
  m.centreDesign();
  assert.deepEqual(m.position,[30,-6]);
  m.toggle();
  assert.equal(m.spot,false);
  assert.deepEqual(m.settings.offset,[0,0]);
});

test('D1 · stop partway, reposition, change design and keep both marks across a reload',()=>{
  const m=make();
  m.settings.size=52;
  m.aim([-35,18]);
  m.toggle();m.advance(1.2);
  const at=m.position;
  m.endJob();
  assert.ok(m.done && !m.locked);
  assert.deepEqual(at,m.position);
  m.settings.design='Compass';m.aim([44,12]);
  complete(m);
  const restored=make();
  restored.restore(JSON.parse(JSON.stringify(m.snapshot())));
  const [first,second]=restored.sheet.history;
  assert.equal(first.elapsed,1.2);
  assert.equal(first.settings.design,'Rosette');
  assert.deepEqual(first.settings.offset,[-35,18]);
  assert.equal(second.settings.design,'Compass');
  assert.deepEqual(second.settings.offset,[44,12]);
  assert.deepEqual(restored.pointer,[44,12]);
  assert.equal(restored.take().stock.laser.history.length,2);
});

test('D1 · repeated passes deepen the same groove, loose pieces and holes survive a reload',()=>{
  const m=make();
  m.load('pine');
  m.settings.mode='Cut';m.settings.size=60;m.settings.cut.passes=2;
  m.aim([-60,0]);
  complete(m);
  assert.equal(m.through,false);
  complete(m);
  assert.equal(m.through,true);
  assert.equal(m.parts.items.length,1);
  assert.equal(m.take(),undefined);
  assert.equal(m.onMaterial([-60,0]),false);
  m.aim([60,0]);complete(m);complete(m);
  assert.deepEqual(m.disc.offset,[60,0]);
  assert.equal(m.parts.items.length,2);
  assert.equal(m.parts.items[0].stock.laser.history.length,2);
  const restored=make();
  restored.restore(JSON.parse(JSON.stringify(m.snapshot())));
  assert.equal(restored.contours.length,2);
  assert.equal(restored.onMaterial([-60,0]),false);
  assert.equal(restored.onMaterial([60,0]),false);
  assert.deepEqual(restored.parts.items.map(p=>p.stock.laser.settings.offset),[[-60,0],[60,0]]);
  assert.deepEqual(restored.parts.items.map(p=>p.id),m.parts.items.map(p=>p.id));
  complete(restored);
  assert.equal(restored.parts.items.length,2,'repeating the same path cannot release a second copy');
  assert.deepEqual(restored.sheet.removed,[0,1]);
});

test('D1 · travel clips paths at the rails without scorching the bare honeycomb',()=>{
  const m=make();
  m.settings.custom=[[[-1,0],[1,0]]];
  m.settings.size=100;m.aim([210,0]);
  m.toggle();
  const marks=m.program.segments.filter(l=>l.op==='mark');
  assert.equal(marks.length,1);
  assert.equal(marks[0].u,215);
  m.advance(marks[0].time+.05);
  assert.equal(m.smoke,0);
  assert.equal(m.firing,false);
});

test('D1 · surface coordinates remain finite on a round blank, cut edge, disc and offcut',()=>{
  const m=make(), disc={size:48,offset:[15,20]};
  for (const type of ['cork','ply']) {
    m.load(type);
    for (const role of ['blank','disc','surround']) {
      const {geometry}=solid(m.sheet,disc,[],role,role==='surround'?[disc]:[]);
      assert.ok(geometry.attributes.uv.array.every(Number.isFinite));
      assert.ok(geometry.groups.some(g=>g.materialIndex===0));
      assert.equal(geometry.groups.some(g=>g.materialIndex===3),role!=='blank');
    }
  }
});

test('D1 · powered jogging uses the selected speed and hand positioning cancels the motor target',()=>{
  const m=make();
  m.jogSpeed=25;m.jogSize=50;
  m.jog('X',1);m.advance(.5);
  near(m.axes.X.position,227.5);
  assert.ok(m.jogging && !m.ready);
  m.aim([-20,10]);m.advance(4);
  assert.deepEqual(m.pointer,[-20,10]);
  m.jog('Y',1);m.advance(.4);m.switchPower();
  m.advance(2);
  assert.deepEqual(m.pointer,[-20,20]);
  assert.ok(!m.jogging);
  m.switchPower();m.settings.frameSpeed=10;
  m.toggle(true);
  near(m.program.segments.filter(l=>l.op==='frame').reduce((n,l)=>n+l.until-l.time,0),4*m.settings.size/10);
});

test('D1 · the rear plate shifts focus below the face without changing gauge contact',()=>{
  const m=make();
  m.load('pine',15);
  const z=m.foot,mark=m.estimate('mark'),cut=m.estimate('cut');
  m.setPlate(3);assert.equal(m.settings.plate,0);
  m.toggleClamp();m.setPlate(3);
  near(m.foot,z-3);near(m.foot+m.settings.plate,m.surface+5);
  assert.ok(m.estimate('mark')<mark && m.estimate('cut')>cut);
  m.setLift(3);
  near(m.estimate('mark'),mark);
});
