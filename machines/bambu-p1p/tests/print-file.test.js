import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js';
import { readFile } from 'node:fs/promises';
import { GLTFLoader, Group, InstancedMesh, MeshoptDecoder, Raycaster, Vector3 } from '../../../engine/rendering/three.js';
import { definitions } from '../../../tools/build/definitions.js';
import { Printer, releaseLift } from '../simulation/mechanics.js';
import { purge } from '../../../engine/processes/printing/purge.js';
import { readPrint } from '../../../engine/processes/printing/print-file.js';
import { miniRocket, spiralVase } from '../simulation/print-samples.js';
import { parsePrint } from '../../../engine/processes/printing/print-gcode.js';
import { E, stride, TOOL, WIDTH } from '../../../engine/processes/printing/print-path.js';
import { bindPrinter } from '../simulation/bindings.js';
import { bindDisplay } from '../ui/lcd.js';
import { sceneContacts } from '../../../engine/physics/scene-contacts.js';

const make = () => new Printer(definitions['bambu-p1p']);
const near = (a,b,tol = .001) => assert.ok(Math.abs(a-b)<tol, a+' vs '+b);
const simple = 'G90\nM83\nG1 X100 Y100 Z0.2 F6000\nG1 X125 E1 F60';
const job = `; HEADER_BLOCK_START
; BambuStudio
; model printing time: 1m 10s; total estimated time: 7m 12s
; filament_colour = #fe5611;#0055ddFF
; filament_type = PLA;PETG
; layer_change_gcode = ; layer num/total_layer_count: ignored
; nozzle_diameter = 0.4
; FEATURE: Custom
M83
M104 S221
M140 S65
M620 S0A
  T0
M621 S0A
T1000
G1 X50 Y265 Z1 F6000
G1 E20
G1 X18 Y1 Z.2
G0 X240 E15
; MACHINE_START_GCODE_END
; CHANGE_LAYER
; LAYER_HEIGHT: 0.2
; OBJECT_ID: 47
G1 X105 Y125 Z.2
; LINE_WIDTH: 0.45
G1 X130 E.8 F1200
G1 Y145 E.6
G1 E-1
G1 X125 Z.7
G1 E1
; FEATURE: Prime tower
; WIPE_TOWER_START
G1 X180 Y180 Z.2
G1 X190 E.5
; FilamentChangeGCodeStart
M620 S1A
G1 X70 Y265
M620.1 E F600 T245
T1
M83
; FLUSH_START
G1 E8
; FLUSH_END
M109 S250
M621 S1A
; FilamentChangeGCodeEnd
G1 X180 Y180 Z.2
G1 Y190 E.3
; WIPE_TOWER_END
; CHANGE_LAYER
; OBJECT_ID: 47
G1 X105 Y125 Z.4
G1 X130 E.8
G1 Y145 E.6
; MACHINE_END_GCODE_START
M620 S255
T255
G1 X20 Y265 E4`;

test('P1P · load raw .3mf.gcode, both ZIP suffixes, metadata and individual plates', () => {
  const plain = readPrint(strToU8(job.replaceAll('\n','\r\n')),'file.3mf.gcode');
  assert.equal(plain.duration,70);
  assert.equal(plain.layers,2);
  assert.equal(plain.deposits,6);
  assert.equal(plain.pieces.length,2);
  assert.deepEqual(plain.pieces.map(p=>p.ends.length),[4,2]);
  assert.deepEqual(plain.filaments,[
    {id:0,type:'PLA',colour:'#fe5611'}, {id:1,type:'PETG',colour:'#0055dd'},
  ]);
  near(plain.moves[plain.pieces[0].ends[0]*stride+WIDTH],.45);
  const zip = zipSync({
    'Metadata/plate_12.gcode':strToU8(job),
    'Metadata/plate_2.gcode':strToU8(simple),
    'Metadata/plate_1.gcode.md5':strToU8('not a plate'),
    'Metadata/project_settings.config':strToU8('{"filament_type":["ABS"]}'),
    'Metadata/slice_info.config':strToU8('<plate><metadata key="index" value="2"/><filament id="1" color="#01cc00"/></plate>'),
    '3D/3dmodel.model':strToU8('not a toolpath'),
  });
  const first = readPrint(zip,'project.gcode.3mf');
  assert.equal(first.deposits,1);
  assert.deepEqual(first.filaments,[{id:0,type:'ABS',colour:'#01cc00'}]);
  assert.deepEqual(first.plates,['Metadata/plate_2.gcode','Metadata/plate_12.gcode']);
  const second = readPrint(zip,'project.3mf.gcode',first.plates[1]);
  assert.deepEqual(second.moves,plain.moves);
  assert.equal(second.plate,first.plates[1]);
});

async function bindPrint(p) {
  const bytes = await readFile(new URL('../assets/model.glb',import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const {scene} = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
  const rig = bindPrinter(scene,p);
  p.parts.createScene = () => sceneContacts(rig.base,rig.base,p.parts,rig.update);
  return rig;
}

test('P1P · a paused first stroke detaches at the nozzle and leaves the replay untouched', async () => {
  const p = make(), rig = await bindPrint(p);
  const plan = parsePrint(simple);
  p.selectPrint(plan);
  p.toggle();
  p.advance(p.remaining-25.3);
  p.stop();
  assert.ok(!p.canFlex);
  p.liftPlate(releaseLift);
  assert.ok(!p.parts.items.length && p.started);
  p.toggle();
  p.advance(12.8);
  p.liftPlate(releaseLift);
  assert.equal(p.plateLift,0);
  p.stop();
  rig.update();
  assert.ok(p.canFlex && rig.node('Spring plate').visible);
  near(p.fraction,.5);
  p.liftPlate(15);
  assert.ok(p.axes.Z.position > 32);
  p.releasePlate();
  p.advance(.1);
  p.toggle();
  near(p.axes.X.position,112.5);
  p.advance(2);
  p.stop();
  p.liftPlate(releaseLift);
  rig.update();
  assert.ok(!p.started && !p.printing && !p.canFlex);
  const [part] = p.parts.items;
  const {path,spec} = part.stock;
  const end = plan.firstEnd*stride;
  near(path.moves[end],114.5);
  near(path.moves[end+E],14.5/25);
  near(plan.moves[end],125);
  near(spec.length,14.5+plan.moves[end+WIDTH]);
  near(spec.height,.2);
  const mesh = rig.partMesh(part);
  assert.equal(mesh.count,1);
  near(mesh.instanceMatrix.array[12],0);
  await p.parts.ready;
  for (let i=0;i<150;i++) p.advance(1/60);
  near(part.position[1],125,.3);
  assert.ok(p.occupied);
  p.clear();
  assert.equal(p.parts.items.length,0);
  p.toggle();
  p.advance(p.remaining+1);
  assert.ok(p.done);
});

test('P1P · LCD stop keeps started objects and skips future supports, tower and colours', () => {
  const p = make();
  p.selectPrint(parsePrint(simple + `
M400 U1
; FEATURE: Support
G1 Y120 E1
; FEATURE: Prime tower
G1 Y140 E1
; FEATURE: Outer wall
; OBJECT_ID: 8
T1
G1 X160 E1`));
  assert.equal(p.plan.pieces.length,4);
  p.toggle();
  p.advance(p.remaining+1);
  assert.ok(p.canFlex && !p.done);
  p.panel.content.rows.at(-1).run();
  assert.match(p.panel.state.message,/release/);
  p.panel.content.rows[0].run();
  for (let i=0; i<30; i++) p.advance(1/60);
  assert.deepEqual(p.parts.items.map(p=>p.stock.path.piece.key),['model']);
  assert.ok(!p.started);
  assert.equal(p.parts.items[0].stock.spec.material,'PLA');
});

test('P1P · the Studio spiral vase rises continuously, follows the chosen reel and keeps a partial print across reloads', async () => {
  const bytes = await readFile(new URL('../examples/' + spiralVase.archive, import.meta.url));
  const plan = readPrint(bytes,spiralVase.name);
  plan.sample = 'vase';
  assert.equal(plan.layers,433);
  assert.equal(plan.duration,3744);
  assert.equal(plan.pieces.length,1);
  near(plan.height,86.4);
  let rising = 0;
  for (const end of plan.pieces[0].ends) {
    const dz = plan.moves[end*stride+2] - plan.moves[(end-1)*stride+2];
    if (dz > 0 && dz < .01) rising++;
  }
  assert.ok(rising > 70000);
  const p = make(), rig = await bindPrint(p);
  p.slot = 2;
  p.setColour(0,'#346321');
  p.selectPrint(plan);
  assert.equal(p.slot,2);
  assert.equal(p.filament.colours[0],'#346321');
  p.panel.tabAt(3);
  assert.equal(p.panel.content.rows.filter(r=>r.s.includes('vase')).length,1);
  p.toggle();
  p.advance(400);
  p.slot = 1;
  p.advance(1200);
  p.stop();
  assert.ok(p.canFlex);
  const current = p.run.point(p.fraction);
  rig.update();
  assert.equal(rig.node('Vase').geometry.attributes.position,undefined);
  const count = rig.node('Printed '+plan.pieces[0].key).count;
  assert.ok(count>1000 && count<plan.deposits);
  function reload(p) {
    const saved = JSON.stringify(p.snapshot());
    assert.ok(saved.length<20000);
    const copy = make();
    copy.restore(JSON.parse(saved));
    copy.selectPrint(plan);
    return copy;
  }
  const copy = reload(p);
  assert.ok(copy.canFlex && !copy.printing);
  assert.deepEqual(copy.run.point(copy.fraction),current);
  near(copy.elapsed,p.elapsed);
  assert.equal(copy.slot,1);
  p.liftPlate(releaseLift);
  rig.update();
  const [part] = p.parts.items;
  assert.equal(rig.partMesh(part).count,count);
  // The sheet is still curved. Check both layers of a tilted, hollow
  // vase, rays through its centre and misses against Three's exhaustive pick.
  const loose = rig.partMesh(part);
  let hits = 0;
  for (const [x,y,z] of [[0,0.41,1],[29,0.55,1],[-9,0.87,-1],[65,0.2,1]]) {
    const origin = loose.localToWorld(new Vector3(x,part.stock.spec.height*y,150*z));
    const direction = new Vector3(0,0,-z).transformDirection(loose.matrixWorld);
    const caster = new Raycaster(origin,direction);
    const active = [], exhaustive = [];
    loose.raycast(caster,active);
    InstancedMesh.prototype.raycast.call(loose,caster,exhaustive);
    assert.deepEqual(active,exhaustive);
    hits += active.length;
  }
  assert.ok(hits >= 4);
  near(part.stock.spec.height,current.z);
  assert.ok(part.stock.spec.height<plan.height);
  assert.equal(part.stock.vase.changes.length,2);
  const again = reload(p);
  const path = again.parts.items[0].stock.path;
  assert.equal(path.piece.ends.length,count);
  near(path.piece.top,current.z);
  assert.equal(path.palette[path.colours[plan.firstEnd]].colours[0],'#346321');
  copy.toggle();
  copy.advance(copy.remaining+1);
  assert.ok(copy.done);
  copy.liftPlate(releaseLift);
  assert.equal(copy.parts.items[0].stock.path.piece.ends.length,plan.deposits);
});

test('P1P · all four fins start on trees, then the rocket, five supports and prime tower detach independently', async () => {
  const bytes = await readFile(new URL('../examples/' + miniRocket.archive, import.meta.url));
  const plan = readPrint(bytes,miniRocket.name);
  assert.equal(plan.layers,320);
  const supports = plan.pieces.filter(piece => piece.support);
  assert.equal(supports.length,5);
  assert.ok(supports.every(piece => piece.bottom === 0));
  const fins = supports.filter(piece => piece.top > 20);
  assert.equal(fins.length,4);
  const hull = plan.pieces.find(piece => !piece.support && piece.key !== 'tower');
  const { moves } = plan;
  const first = hull.ends.find(end => moves[end*stride+TOOL] === 2);
  const tips = hull.ends.filter(end => moves[end*stride+TOOL] === 2 && moves[end*stride+2] === moves[first*stride+2]);
  // One 0.2 mm interface clearance below the first 0.2 mm red layer.
  for (const tree of fins) {
    assert.ok(tree.ends.some(end => {
      const j = end*stride;
      return end < first && Math.abs(moves[first*stride+2]-moves[j+2]-.4) < .001 &&
        tips.some(t => Math.hypot(moves[t*stride]-moves[j],moves[t*stride+1]-moves[j+1]) < .65);
    }));
  }
  assert.deepEqual(plan.filaments.map(f => f.colour), ['#ffffff','#ff9016','#ff0000','#10bdef']);
  assert.deepEqual(plan.filaments.map(f => f.type), ['PLA','PLA Silk+','PLA','PLA Translucent']);
  const p = make();
  const rig = await bindPrint(p);
  p.setAms(false);
  p.panel.tabAt(3);
  const choose = name => p.panel.content.rows.find(r => r.s === 'G '+name).run();
  p.panel.loadSample = sample => {
    assert.equal(sample,'rocket');
    p.selectPrint({...plan,sample});
  };
  choose(miniRocket.name);
  assert.ok(p.ams);
  p.panel.tabAt(3);
  assert.equal(p.panel.content.rows.filter(r => r.s.includes(miniRocket.name)).length,1);
  choose(miniRocket.name);
  p.panel.press('OK');
  p.timeScale = 600;
  for (let i=0; i<400 && p.printing; i++) p.advance(.1);
  assert.ok(p.done);
  assert.equal(p.waste.length,plan.purges.size+1);
  assert.ok(plan.purges.size > 100);
  assert.ok(p.waste.every(c => c.resting));
  assert.ok(p.waste.some(c => c.y > 3*purge.radius));
  for (const [i,a] of p.waste.entries()) {
    assert.equal(a.id,i+1);
    for (const b of p.waste.slice(0,i)) {
      assert.ok(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z) > 2*purge.radius-.4);
    }
  }
  p.liftPlate(releaseLift-1);
  rig.update();
  assert.equal(p.parts.items.length,0);
  const trees = supports.map(s => rig.node('Printed '+s.key));
  p.liftPlate(releaseLift);
  rig.update();
  assert.equal(p.parts.items.length,7);
  const rocket = p.parts.items.find(item => item.stock.path.piece === hull);
  const loose = p.parts.items.filter(item => item.stock.path.piece.support);
  assert.equal(loose.length,5);
  for (const [i,part] of loose.entries()) {
    assert.equal(rig.partMesh(part),trees[i]);
    assert.equal(trees[i].count,supports[i].ends.length);
    assert.ok(rig.targets.has(trees[i]));
  }
  const { piece, palette, colours } = rocket.stock.path;
  near(piece.top,64);
  const inks = new Set();
  for (const end of piece.ends) inks.add(palette[colours[end]].colours[0]);
  assert.deepEqual(inks,new Set(plan.filaments.map(f => f.colour)));
  await p.parts.ready;
  const start = p.parts.items.map(o=>o.position);
  p.advance(1/60);
  assert.equal(new Set(p.parts.items.map(o=>o.body)).size,7);
  for (const [i,o] of p.parts.items.entries()) {
    near(o.position[0],start[i][0],.1);
    near(o.position[2],start[i][2],.1);
  }
  for (let i=0;i<240 && p.parts.active;i++) p.advance(1/60);
  assert.ok(!p.parts.active);
  assert.ok(p.parts.items.every(o => o.position[1]>120 && o.position[1]<150));
  assert.ok(p.canClearPlate && p.parts.items.every(o => p.onPlate(o)));
  const [x,y,z] = rocket.position;
  p.parts.grab(rocket,[0,32,0],[x,y+32,z]);
  // A burst of pointer events must not consume future physics frames.
  for (let i=0; i<80; i++) p.parts.moveGrip([x+i*3,230,z]);
  p.parts.moveGrip([x,230,z]);
  p.advance(.016);
  assert.ok(rocket.position[1] > y && rocket.position[1] < y+22);
  near(rocket.position[0],x,1);
  for (let i=0; i<6; i++) p.advance(1/60);
  assert.ok(rocket.position[1]>165);
  assert.ok(loose.every(o => o.position[1]<150));
  p.parts.remove(loose[0]);
  rig.update();
  assert.ok(!rig.targets.has(trees[0]) && rig.partMesh(rocket));
  p.clear();
  rig.update();
  assert.deepEqual(p.parts.items.map(o => o.id),[rocket.id]);
  assert.ok(p.occupied && !p.canClearPlate && p.parts.grip.part === rocket);
  assert.ok(trees.every(tree => !rig.targets.has(tree)));
  p.parts.drop();
  for (let i=0; i<160 && p.parts.active; i++) p.advance(1/60);
  assert.ok(p.canClearPlate);
  p.clear();
  assert.ok(!p.parts.world && !p.occupied && !p.canClearPlate);
  assert.equal(p.waste.length,plan.purges.size+1);
  p.toggle();
  assert.ok(p.printing && !p.canClearPlate);
});

test('P1P · a complete swipe between two frames carries the rocket to the bench without a jump', async () => {
  const p = make();
  await bindPrint(p);
  p.selectPrint(readPrint(await readFile(new URL('../examples/' + miniRocket.archive, import.meta.url)),miniRocket.name));
  p.toggle();
  p.advance(p.remaining+1);
  p.liftPlate(releaseLift);
  await p.parts.ready;
  const { parts } = p;
  for (let i=0; i<180 && parts.active; i++) p.advance(1/60);
  const rocket = parts.items.find(o => o.stock.spec.label === 'Part');
  const [x,y,z] = rocket.position;
  parts.grab(rocket,[0,32,0],[x,y+32,z],36,(_,depth) => depth < 205 ? 195 : 70);
  parts.moveGrip([0,70,380]);
  parts.drop(true);
  near(rocket.position[2],z);
  for (let i=0; i<180 && parts.active; i++) {
    const previous = rocket.position[2];
    p.advance(1/60);
    assert.ok(Math.abs(rocket.position[2]-previous) < 30);
  }
  assert.ok(!parts.grip && rocket.position[2] > 300 && rocket.position[1] < 50);
  p.clear();
  assert.deepEqual(parts.items.map(o => o.id),[rocket.id]);
  assert.ok(!p.occupied && !p.canClearPlate);
});

test('P1P · sleeping supports follow Z, the bed stops at the nozzle and the head pushes the rocket', async () => {
  const p = make();
  await bindPrint(p);
  p.selectPrint(readPrint(await readFile(new URL('../examples/' + miniRocket.archive, import.meta.url)),miniRocket.name));
  p.toggle();
  p.advance(p.remaining+1);
  p.liftPlate(releaseLift);
  await p.parts.ready;
  const { items } = p.parts;
  const rocket = items.find(o => o.stock.spec.label === 'Part');
  const settle = () => {
    for (let i=0; i<180 && (p.travel.size || p.parts.active); i++) p.advance(1/60);
    assert.equal(p.travel.size,0);
  };
  settle();
  assert.ok(items.every(o => o.body.isSleeping()));
  const relative = items.map(o => o.position[1]+p.axes.Z.position);
  p.timeScale = 600;
  p.command('Z',256);
  p.advance(0); // first animation frame after idle
  assert.ok(p.busy && p.axes.Z.position === 191);
  for (const z of [256,155]) {
    p.move('Z',z);
    for (let i=0; i<120 && p.travel.size; i++) {
      p.advance(1/60);
      items.forEach((o,j) => near(o.position[1]+p.axes.Z.position,relative[j],.6));
    }
    near(p.axes.Z.position,z);
  }
  p.move('Y',128);
  settle();
  p.move('Z',0);
  settle();
  near(p.axes.Z.position,64,.6);
  near(rocket.position[1]+p.axes.Z.position,316,.4);
  assert.ok(p.canClearPlate);
  p.move('X',45);
  settle();
  p.move('Z',45);
  settle();
  const [x,,z] = rocket.position;
  p.move('X',195);
  settle();
  assert.ok(Math.hypot(rocket.position[0]-x,rocket.position[2]-z)>5);
});

test('P1P · uploaded support interfaces join crossing branches but stay separate from the model, other trees and tower', () => {
  const plan = parsePrint(`G90
M83
; OBJECT_ID: 9
; FEATURE: Support
G1 X12 Y10 Z0.2 F600
G1 X22 E1
G1 X50
G1 X60 E1
;TYPE:Support material interface
G1 X17 Y5 Z0.4
G1 Y15 E1
; FEATURE: Support transition
G1 X50 Y10
G1 X60 E1
; FEATURE: Prime tower
G1 X120
G1 X130 E1
; FEATURE: Outer wall
G1 X12 Y10 Z0.6
G1 X60 E2`);
  assert.deepEqual(plan.pieces.map(p=>[p.key,p.ends.length]),[['support-1',2],['support-2',2],['tower',1],['9',1]]);
  near(plan.pieces[3].bottom,.4);
  assert.equal(plan.pieces.reduce((n,p)=>n+p.ends.length,0),plan.deposits);
});

test('P1P · reject unsliced projects, empty files, corrupt archives and impossible extrusion', () => {
  assert.throws(()=>readPrint(zipSync({'3D/model.model':strToU8('model')}),'raw.3mf'),/Slice the plate/);
  assert.throws(()=>readPrint(strToU8('PK bad'),'bad.3mf'),/Cannot open/);
  for (const text of ['','G1 X1 F20\nG1 E1','G28\nG1 X25 E-1']) assert.throws(()=>parsePrint(text),/No printable/);
  assert.throws(()=>parsePrint(simple+'\nG1 X301 E1'),/outside/);
});

test('P1P · arcs, full circles, modal extrusion and positioning, coordinate resets and hops', () => {
  const plan = parsePrint(`M82
G1 X100 Y100 Z.2 F600
G92 E32
G2 X120 Y100 I10 J0 E33
G1 Z.8 E32.5
G1 Z.2 E33
G91
M83
G3 X-20 R10 E1
G90
G3 I10 J0 E2
G1 Z.4
G1 X125 E1`);
  assert.equal(plan.layers,2);
  const {moves,pieces} = plan;
  let sum=0;
  for (const n of pieces[0].ends) sum+=moves[n*stride+E];
  near(sum,5);
  assert.ok(pieces[0].ends.length>100);
  near(moves.at(-stride),125);
  near(moves.at(-stride+1),100);
  near(moves.at(-stride+2),.4);
});

test('P1P · feed interpolation, M400 pause, time-lapse, mid-print slot change and virtual AMS banks', () => {
  const p = make();
  p.setAms(false);
  p.selectPrint(parsePrint(simple+'\nM400 U1\nM620 S5A\nT5\nM621 S5A\nG1 Y115 E1'));
  assert.ok(p.ams);
  const prep = p.remaining - p.plan.duration;
  p.toggle();
  p.advance(prep + p.plan.duration-35);
  near(p.axes.X.position,105,.02);
  near(p.axes.Y.position,100);
  near(p.axes.Z.position,.2);
  const at = p.elapsed;
  p.stop();
  p.advance(8);
  near(at,p.elapsed);
  p.toggle();
  p.timeScale = 600;
  p.advance(1);
  assert.equal(p.status,'Paused');
  near(p.axes.X.position,125);
  near(p.axes.Y.position,100);
  p.toggle();
  p.advance(1);
  assert.equal(p.progress,1);
  assert.equal(p.slot,1);
  assert.equal(p.bank,1);
  assert.equal(p.waste.length,2);
  assert.ok(p.reelTravel[1]>0);
  p.clear();
  assert.equal(p.bank,0);
  p.setAms(false);
  p.toggle();
  assert.equal(p.printing,false);
  p.selectPrint(parsePrint(simple));
  p.toggle();
  p.advance(100);
  assert.ok(p.done && p.reelTravel[4]>0);
  p.clear();
  p.selectPrint(null);
  assert.equal(p.totalLayers,432);
});

test('P1P · the LCD runs the loaded plate and reload never reinterprets it as the sample', () => {
  const p = make();
  p.selectPrint(parsePrint(job,'Striped.3mf.gcode'));
  p.panel.tabAt(3);
  const file = p.panel.content.rows.find(r=>r.s.includes('Striped'));
  file.run();
  p.panel.content.rows[0].run();
  assert.ok(p.printing);
  assert.deepEqual([p.hotend,p.heatbed],[221,65]);
  p.advance(60);
  assert.ok(p.progress>0 && p.progress<1);
  const q = make();
  q.restore(JSON.parse(JSON.stringify(p.snapshot())));
  assert.equal(q.progress,0);
  assert.equal(q.started,false);
  assert.equal(q.hotend,0);
  assert.equal(q.fileName,'Spiral vase.gcode');
});

test('P1P · fractional progress redraws only the 4× LCD bar until the next clock tick', () => {
  const p = make(), rectangles = [];
  p.selectPrint(parsePrint(simple));
  p.toggle();
  p.advance(p.remaining-12.35);
  const ctx = {
    scale() {}, beginPath() {}, moveTo() {}, lineTo() {}, fill() {}, strokeRect() {}, fillText() {}, drawImage() {},
    fillRect(...args) { rectangles.push([...args,this.fillStyle]); },
  };
  const previous = globalThis.document;
  globalThis.document = { createElement:() => ({ getContext:() => ctx }) };
  try {
    let glass;
    const update = bindDisplay(p,() => new Group(),(node,kind) => { if (kind === 'lcd') glass = node; });
    const { map } = glass.material;
    const copies = [];
    const renderer = { copyTextureToTexture(source,target,region,offset) {
      assert.equal(target,map);
      copies.push([offset.x,offset.y,source.image.width,source.image.height]);
    } };
    update();
    assert.deepEqual([map.image.width,map.image.height],[768,256]);
    glass.material.onBeforeRender(renderer);
    map.onUpdate?.(map);
    const version = map.version;
    rectangles.length = 0;
    p.advance(.01);
    update();
    assert.equal(map.version,version);
    assert.deepEqual(rectangles,[[24,54,121,4,'#6788ac'],[24,54,121*p.progress,4,'#d1faff']]);
    glass.material.onBeforeRender(renderer);
    rectangles.length = 0;
    update();
    glass.material.onBeforeRender(renderer);
    assert.equal(rectangles.length,0);
    assert.deepEqual(copies,[[96,24,484,16]]);
    p.advance(1);
    update();
    assert.ok(map.version > version);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('P1P · deposited strands match the toolhead, keep their material and release as independent parts', async () => {
  const p = make(), rig = await bindPrint(p);
  p.selectPrint(parsePrint(job));
  p.toggle();
  p.advance(p.remaining+1);
  rig.update();
  assert.ok(p.done && !rig.node('Vase').visible);
  const piece = rig.node('Printed 47');
  assert.equal(piece.count,4);
  assert.ok(piece.instanceColor.getX(0) > piece.instanceColor.getZ(0));
  assert.ok(piece.instanceColor.getX(3) < piece.instanceColor.getZ(3));
  assert.equal(p.slot,1);
  assert.equal(p.waste.length,2);
  p.liftPlate(releaseLift);
  rig.update();
  const [part,tower] = p.parts.items;
  assert.equal(rig.partMesh(part),piece);
  assert.equal(rig.partMesh(tower).count,2);
  assert.equal(part.stock.spec.material,'PLA / PETG');
  await p.parts.ready;
  for(let i=0;i<120 && p.parts.active;i++) p.advance(1/60);
  near(part.position[1],125,.4);
  assert.ok(p.occupied);
  for(const item of [part,tower]) p.parts.remove(item);
  rig.update();
  assert.equal(rig.partMesh(part),undefined);
});

test('P1P · a flush stays over the chute until the new material has purged', () => {
  const p = make(), fast = make(), plan = parsePrint(job);
  for (const printer of [p,fast]) {
    printer.selectPrint(plan);
    printer.toggle();
  }
  let purged = false;
  while (p.printing && p.hours < 1) {
    p.advance(.1);
    if (p.status !== 'Purging' || p.slot !== 1) continue;
    purged = true;
    assert.equal(p.waste.length,1);
    assert.ok(p.overtravel>0);
    near(p.axes.X.position,53);
  }
  assert.ok(purged && p.done);
  assert.equal(p.waste[1].filament.material,'petg');
  assert.equal(p.waste.length,2);
  fast.timeScale=600;
  fast.advance(2);
  assert.deepEqual(fast.run.colours,p.run.colours);
  assert.equal(fast.waste.length,2);
  for (const [i,v] of p.reelTravel.entries()) near(fast.reelTravel[i],v);
});

test('P1P · supports joined only by a future bridge detach separately at a pause', () => {
  const p = make();
  p.selectPrint(parsePrint(`G90
M83
; FEATURE: Support
G1 X40 Y50 Z.2 F600
G1 X50 E1
G1 X70
G1 X80 E1
M400 U1
; FEATURE: Support interface
G1 Z.4
G1 X40 E4`));
  assert.equal(p.plan.pieces.length,1);
  p.toggle();
  p.advance(p.remaining+1);
  assert.ok(p.canFlex);
  p.liftPlate(releaseLift);
  assert.equal(p.parts.items.length,2);
  for (const {stock} of p.parts.items) {
    assert.equal(stock.spec.label,'Support');
    assert.equal(stock.path.piece.ends.length,1);
    near(stock.spec.height,.2);
  }
});

test('P1P · the finished Studio vase travels with the sheet and flexes off onto the bench', async () => {
  const p = make(), rig = await bindPrint(p);
  const plan = readPrint(await readFile(new URL('../examples/' + spiralVase.archive, import.meta.url)),spiralVase.name);
  plan.sample = 'vase';
  p.selectPrint(plan);
  p.toggle();
  p.advance(120);
  p.toggleSheet();
  assert.ok(!p.sheetOff && p.printing);
  p.advance(p.remaining+1);
  p.toggleSheet();
  assert.ok(p.sheetMoving && !p.canFlex);
  p.advance(2);
  rig.update();
  assert.ok(p.sheetOff && p.canFlex);
  near(rig.node('Print').matrixWorld.elements[14]*1000,380);
  p.liftPlate(releaseLift);
  await p.parts.ready;
  for (let i=0; i<180 && p.parts.active; i++) p.advance(1/60);
  const [vase] = p.parts.items;
  near(vase.position[1],.65,.15);
  near(vase.position[2],380+vase.stock.path.z,.2);
  assert.ok(p.occupied && p.canClearPlate);
  p.toggleSheet();
  assert.ok(p.sheetOff && !p.sheetMoving);
  p.clear();
  p.toggleSheet();
  p.advance(2);
  assert.ok(!p.sheetOff && !p.sheetMoving && !p.hardwareError);
});
