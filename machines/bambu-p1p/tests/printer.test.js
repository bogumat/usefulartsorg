import { modelPath } from '../../../tools/build/catalogue.js';
import { sceneContacts } from '../../../engine/physics/scene-contacts.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Box3, GLTFLoader, MeshoptDecoder, Raycaster, Vector2, Vector3 } from '../../../engine/rendering/three.js';
import { machines } from '../../../tools/build/catalogue.js';
import { definitions } from '../../../tools/build/definitions.js';
import { Printer, segments, duration, around, printPoint } from '../simulation/mechanics.js';
import { bindPrinter } from '../simulation/bindings.js';
import { advanceWaste, purge, releaseWaste } from '../../../engine/processes/printing/purge.js';
import { hexColour } from '../../../engine/processes/printing/filament.js';
import { actionHint, controlFor } from '../../../engine/interactions/interactions.js';
import { restoreSession, saveSession } from '../../../website/workshop/session.js';

const id = 'bambu-p1p';
const spec = definitions[id];
const near = (a, b, tolerance = 0.001) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);
const world = part => part.getWorldPosition(new Vector3()).multiplyScalar(1000);

async function bind(model) {
  const file = await readFile(modelPath(id));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
    '',
  );
  return bindPrinter(scene, model);
}

test('P1P · catalogue, lid hinge and four reels belong to the removable AMS', async () => {
  assert.equal(machines.find(entry => entry.id === id).model, 'Bambu Lab P1P');
  const model = new Printer(spec),
    rig = await bind(model);
  const ams = rig.node('AMS'),
    lid = rig.node('AMSLid');
  const top = object => new Box3().setFromObject(object, true).max.y;
  const holder = rig.node('RearHolder'),
    external = rig.node('ExternalSpool');
  assert.ok(ams.visible && ams.parent === rig.base);
  assert.equal(holder.visible, false);
  assert.equal(holder.getObjectByName('ExternalSpool'), external);
  assert.equal(lid.parent, ams);
  assert.ok(top(ams) > top(rig.node('Chassis')) + 0.22);
  const pivot = world(lid),
    closed = top(lid);
  model.lid.set(1, true);
  model.advance(1);
  rig.update();
  assert.deepEqual(world(lid), pivot);
  assert.ok(top(lid) > closed + 0.15);
  for (const [object, action] of rig.targets) {
    let pickable = false;
    object.traverse(part => {
      if (part.isMesh && controlFor(part, rig.targets) === action) pickable = true;
    });
    assert.ok(pickable && actionHint(action).every(Boolean), object.name);
  }
  model.slot = 2;
  model.jog('X', 1);
  model.setAms(false);
  rig.update();
  assert.equal(ams.visible, false);
  assert.equal(holder.visible, true);
  assert.ok(world(external).z < -194);
  assert.equal(model.feed, 0);
  assert.equal(model.lid.value, 0);
  assert.equal(model.busy, false);
  for (let i = 1; i <= 4; i++) assert.equal(rig.node('Spool' + i).parent, ams);
  model.setAms(true);
  rig.update();
  assert.ok(ams.visible);
  assert.equal(holder.visible, false);
  assert.equal(model.feed, 2);
  near(model.axes.X.position, 138);
  near(top(lid), closed);
});

test('P1P · head, gantry, bed and moving lines follow the 256 mm travel limits', async () => {
  const model = new Printer(spec),
    rig = await bind(model);
  for (const x of [0, 256])
    for (const y of [0, 256])
      for (const z of [0, 256]) {
        for (const [axis, target] of Object.entries({ X: x, Y: y, Z: z })) {
          model.command(axis, target ? 500 : -20);
        }
        rig.update();
        const tip = world(rig.node('Toolhead')),
          plate = world(rig.node('Bed'));
        near(tip.x - plate.x, x - 128);
        near(plate.z - tip.z, y - 128);
        near(tip.y - plate.y, z);
        for (const post of [-151,151,0]) {
          const screw = rig.node('LeadScrew'+post);
          const bracket = new Box3().setFromObject(rig.node('ZBearing'+post),true);
          const thread = new Box3().setFromObject(screw,true);
          assert.ok(bracket.min.y*1000 > plate.y+3);
          assert.ok(thread.min.y*1000 < plate.y && thread.max.y*1000 > plate.y);
          near(screw.rotation.y,z*Math.PI/2);
        }
        for (const line of rig.node('Moving feed').children) {
          assert.ok(line.geometry.attributes.position.array.every(Number.isFinite));
        }
      }
  for (const size of [0.1, 1, 10]) {
    model.jogSize = size;
    model.jog('Z', -1);
  }
  near(model.axes.Z.position, 244.9);
});

test('P1P · framing the empty printer leaves the legacy vase selectable after deposition', async () => {
  const model = new Printer(spec), rig = await bind(model);
  const vase = rig.node('Vase');
  // The viewer sizes its floor shadow before the first print.
  new Box3().setFromObject(rig.base, true);
  assert.equal(vase.geometry.attributes.position, undefined);
  model.toggle();
  model.advance(90);
  rig.update();
  const start = vase.localToWorld(new Vector3(80, .5, 0));
  const direction = vase.localToWorld(new Vector3(0, .5, 0)).sub(start).normalize();
  assert.ok(new Raycaster(start, direction).intersectObject(vase).length > 0);
});

test('P1P · the nozzle follows the last deposited point and previous colours survive AMS changes', async () => {
  const model = new Printer(spec),
    rig = await bind(model);
  const vase = rig.node('Vase');
  assert.equal(vase.geometry.attributes.position, undefined);
  model.slot = 1;
  model.toggle();
  model.advance(55);
  rig.update();
  const tip = world(rig.node('Toolhead'));
  const end = new Vector3().fromBufferAttribute(
    vase.geometry.attributes.position,
    2 * Math.ceil(model.layers.length + model.fraction) + 1,
  );
  near(tip.distanceTo(vase.localToWorld(end).multiplyScalar(1000)), 0, 0.1);
  assert.notEqual(rig.node('Spool2').rotation.x, 0);
  near(rig.node('Spool3').rotation.x, 0);
  model.slot = 2;
  model.advance(2);
  rig.update();
  model.setAms(false);
  assert.equal(model.printing, false);
  model.move('Z', 0);
  near(model.axes.Z.position, printPoint(model.layers.length + model.fraction).z);
  model.toggle();
  model.advance(duration);
  rig.update();
  assert.ok(model.done && !model.printing);
  near(model.elapsed, duration, 1e-8);
  model.advance(180); // cool down
  assert.equal(model.busy, false);
  assert.equal(vase.geometry.drawRange.count, 6 * segments);
  assert.deepEqual(
    vase.geometry.groups.map(group => group.materialIndex),
    [1, 2, 0],
  );
  model.clear();
  rig.update();
  assert.equal(vase.visible, false);
  assert.equal(vase.geometry.groups.length, 0);
  assert.equal(model.ams, false);
});

test('P1P · tab storage remembers a detached AMS, chosen slot and paused work', () => {
  const memory = new Map();
  globalThis.sessionStorage = { setItem: (k, v) => memory.set(k, v), getItem: k => memory.get(k) };
  try {
    const model = new Printer(spec);
    model.slot = 1;
    model.setAms(false);
    model.toggle();
    model.timeScale = 10;
    model.advance(7.1);
    near(model.elapsed, 24.4);
    near(model.axes.Z.position, printPoint(model.layers.length + model.fraction).z);
    saveSession(id, model);
    const restored = restoreSession(id, spec);
    assert.equal(restored.ams, false);
    assert.equal(restored.timeScale, 10);
    assert.deepEqual(restored.waste, model.waste);
    near(restored.elapsed, model.elapsed);
    assert.equal(restored.axes.Z.ticks, model.axes.Z.ticks);
    assert.equal(restored.printing, false);
    assert.deepEqual(restored.layers, model.layers);
    restored.setAms(true);
    assert.equal(restored.feed, 1);
    restored.toggle();
    restored.advance(1);
    assert.equal(restored.layers.at(-1), 1);
    restored.lid.set(0.57);
    saveSession(id, restored);
    near(restoreSession(id, spec).lid.value, 0.57);
  } finally {
    delete globalThis.sessionStorage;
  }
});

test('P1P · each reel accepts hex colours and remembers its own material', async () => {
  assert.equal(hexColour(' fA7 '), '#ffaa77');
  assert.equal(hexColour('#09C'), '#0099cc');
  assert.equal(hexColour('a0b1c2'), '#a0b1c2');
  for (const value of ['#12345', '#abc1234', 'red', '##abc', null]) assert.equal(hexColour(value), null);

  const p = new Printer(spec), rig = await bind(p);
  const colour = (node, name) => {
    let hex;
    rig.node(node).traverse(o => {
      if (o.material?.name === name) hex = o.material.color.getHexString();
    });
    return hex;
  };
  const codes = ['234567', '341001', '6600ff', '334455'];
  codes.forEach((hex, i) => {
    p.slot = i;
    p.setColour(0, hex);
    p.setColour(0, 'invalid');
  });
  p.slot = 0;
  p.setMaterial('petg');
  p.setMaterial('unknown');
  rig.update();
  codes.forEach((hex, i) => {
    assert.equal(colour('Spool' + (i+1), 'PLA' + (i+1) + ' winding'), hex);
    assert.equal(colour('AMS', 'PLA' + (i+1)), hex);
  });
  assert.match(actionHint(rig.targets.get(rig.node('Spool1')))[0], /PETG · #234567/);
  assert.equal(colour('ExternalSpool', 'PLA1 winding'), 'eee3d2');
  p.setAms(false);
  p.setColour(0, '#fa7');
  rig.update();
  assert.equal(colour('ExternalSpool', 'PLA1 winding'), 'ffaa77');
  assert.equal(colour('ExternalSpool', 'Ivory'), 'eeeade');
  assert.equal(colour('Spool1', 'PLA1 winding'), codes[0]);
  p.setAms(true);
  assert.equal(p.filament.material, 'petg');
  p.panel.go('print');
  assert.ok(p.panel.content.ink.some(item => item.s?.startsWith('PETG')));
  p.toggle();
  assert.deepEqual([p.hotend, p.heatbed], [250, 75]);
  p.advance(54);
  assert.equal(p.status, 'Printing');
  assert.equal(p.waste[0].filament.colours[0], '#234567');
  rig.update();
  assert.equal(rig.node('Purge waste').children.at(-1).material.color.getHexString(), codes[0]);
});

test('P1P · four-colour silk, solid changes and old purge curls survive editing a live reel and reloading', async () => {
  const p = new Printer(spec);
  p.setMaterial('silk');
  const pigments = ['#ff0077', '#ffdd22', '#0055ff', '#008899'];
  pigments.forEach((hex, i) => p.setColour(i, hex));
  p.toggle();
  p.advance(42);
  const first = p.filament;
  p.setColour(1, '#222');
  p.advance(20);
  assert.deepEqual(p.waste[0].filament, first);
  assert.deepEqual(first.colours, pigments);
  const base = p.layers[0];
  const boundary = p.layers.length;
  assert.ok(p.fraction > 0);
  p.setMaterial('petg');
  p.setColour(0, '#abcdef');
  p.advance(1);
  assert.equal(p.status, 'Heating');
  assert.equal(p.layers.length, boundary);
  p.advance(20);
  assert.equal(p.layers[boundary], base);
  assert.notEqual(p.layers[boundary + 1], base);
  for (let i = 0; i < 9; i++) {
    p.setColour(0, '#33000' + i);
    p.advance(1);
  }
  assert.ok(p.layers.at(-1) > 9);
  const restored = new Printer(spec);
  restored.restore(JSON.parse(JSON.stringify(p.snapshot())));
  assert.deepEqual(restored.layers, p.layers);
  assert.deepEqual(restored.palette, p.palette);
  assert.deepEqual(restored.filaments, p.filaments);
  assert.deepEqual(restored.waste, p.waste);
  const rig = await bind(restored), vase = rig.node('Vase');
  assert.equal(vase.geometry.groups.length, 11);
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
  vase.material[base].onBeforeCompile(shader);
  assert.deepEqual(shader.uniforms.pigments.value.map(c => '#' + c.getHexString()), ['#ff0077', '#222222', '#0055ff', '#008899']);
  assert.equal(vase.material[p.layers.at(-1)].color.getHexString(), '330008');
  restored.setMaterial('silk');
  assert.equal(restored.filament.colours[1], '#222222');
  restored.clear();
  rig.update();
  assert.equal(vase.geometry.groups.length, 0);
  assert.deepEqual(restored.waste[0].filament, first);
});

test('P1P · existing four-slot jobs restore with their original colours', () => {
  const p = new Printer(spec);
  p.toggle();
  p.advance(60);
  const old = { ...p.snapshot(), version: 2, layers: p.layers.join('') };
  delete old.palette;
  delete old.filaments;
  delete old.waste[0].filament;
  const restored = new Printer(spec);
  restored.restore(old);
  restored.setColour(0, '#121212');
  assert.deepEqual(restored.layers, p.layers);
  assert.equal(restored.palette[restored.layers[0]].colours[0], spec.ams.slots[p.slot].colour);
  assert.equal(restored.waste[0].filament.colours[0],spec.ams.slots[p.slot].colour);
});

test('P1P · real time, simulated time and speed mode are independent', () => {
  const p = new Printer(spec),
    fast = new Printer(spec);
  assert.equal(p.timeScale, 1);
  assert.ok(duration > 1000 && duration < 1300);
  near(printPoint(around * 2).z - printPoint(around).z, 0.2);
  near(printPoint(segments).z, 86.4);
  p.toggle();
  fast.toggle();
  fast.timeScale = 60;
  fast.advance(1);
  for (let i = 0; i < 3600; i++) p.advance(1 / 60);
  near(p.elapsed, 13.4);
  near(fast.elapsed, p.elapsed);
  assert.deepEqual(p.layers, fast.layers);
  assert.equal(p.waste.length, 1);
  p.mode = 0;
  p.advance(2);
  near(p.elapsed, 14.4);
  p.mode = 3;
  p.advance(5);
  near(p.elapsed, 22.7);
  p.toggle();
  p.advance(500);
  near(p.elapsed, 22.7);
  p.toggle();
  p.advance(p.remaining + 0.01);
  assert.ok(p.done);
  assert.equal(p.waste.length, 1);
});

test('P1P · the rear winding feeds upwards towards the inlet and reverses on retraction', async () => {
  const p = new Printer(spec), rig = await bind(p);
  p.setAms(false);
  rig.update();
  const reel = rig.node('ExternalSpool');
  // Track the actual take-off point on the rim in the rear bracket frame.
  const start = rig.node('RearHolder').localToWorld(new Vector3(-.088,-.006,-.053));
  const rim = reel.worldToLocal(start.clone());
  p.extrude(9);
  rig.update();
  assert.ok(reel.localToWorld(rim.clone()).y > start.y);
  p.extrude(-9);
  rig.update();
  near(reel.localToWorld(rim).distanceTo(start),0,1e-6);
  p.setAms(true);
  p.slot = 0;
  p.extrude(9);
  rig.update();
  near(rig.node('Spool1').rotation.x,.1);
  near(reel.rotation.x,0);
});

test('P1P · LCD extrusion waits for measured heat, feeds progressively and retracts without unloading', () => {
  const p = new Printer(spec), panel = p.panel;
  const press = (...keys) => keys.forEach(k => panel.press(k));
  press('Down','Right','OK',...Array(17).fill('Up'),'OK');
  assert.equal(p.hotend,170);
  p.advance(28.99);
  panel.tap(110,39);
  assert.match(panel.state.message,/170/);
  assert.equal(p.feeding,null);
  near(p.reelTravel[p.reel],0);
  assert.equal(p.strands.length,0);
  press('OK');
  p.advance(1);
  assert.equal(p.busy,false);
  press('OK');
  assert.equal(p.status,'Extruding');
  assert.ok(p.busy);
  p.advance(1);
  near(p.reelTravel[p.reel],4);
  const first = p.strands[0];
  near(first.length*first.diameter**2,4*1.75**2);
  p.jogExtruder(); // another request cannot restart the in-flight feed
  p.advance(2);
  near(p.reelTravel[p.reel],10);
  assert.equal(p.busy,false);
  assert.equal(p.started,false);
  assert.equal(p.hasDeposit,false);
  assert.equal(p.waste.length,0);
  panel.tap(110,9);
  assert.equal(p.status,'Retracting');
  p.advance(3);
  assert.ok(p.loaded && first.resting);
  near(p.reelTravel[p.reel],0);
  assert.ok(p.canClearPlate);
  p.clear();
  assert.equal(p.strands.length,0);
});

test('P1P · manual feed respects unloaded, calibration, running and paused states and the thermal cutoff', () => {
  const p = new Printer(spec);
  p.hotend = p.nozzle = 220;
  p.loaded = false;
  p.jogExtruder();
  assert.equal(p.feeding,null);
  p.loaded = true;
  p.calibration = 10;
  p.jogExtruder();
  assert.equal(p.feeding,null);
  p.reset();
  p.toggle();
  p.advance(40);
  p.jogExtruder();
  assert.equal(p.feeding,null);
  p.stop();
  const elapsed = p.elapsed, n = p.layers.length;
  p.jogExtruder();
  p.toggle();
  assert.equal(p.printing,false);
  p.advance(3);
  assert.equal(p.strands.length,1);
  assert.equal(p.elapsed,elapsed);
  assert.equal(p.layers.length,n);
  p.toggle();
  assert.ok(p.printing);
  p.advance(1);
  assert.ok(p.elapsed > elapsed && p.strands[0].resting);
  p.stop();
  p.hotend = 0;
  p.nozzle = 171.6;
  p.timeScale = 60;
  const start = p.reelTravel[p.reel];
  p.jogExtruder();
  p.advance(1);
  near(p.reelTravel[p.reel]-start,4);
  assert.equal(p.feeding,null);
});

test('P1P · Feeding menu draws from the rear reel at the tip, then coils on the moving bed', async () => {
  const p = new Printer(spec), rig = await bind(p);
  p.setAms(false);
  p.move('X',103);
  p.move('Y',94);
  p.hotend = p.nozzle = 220;
  p.setColour(0,'#016cb2');
  p.panel.tabAt(1);
  p.panel.tap(53,56);
  assert.equal(p.panel.page,'feed');
  p.panel.tap(144,55);
  p.advance(3);
  rig.update();
  const root = rig.node('Manual extrusion'), tube = root.children[0];
  assert.equal(tube.material.color.getHexString(),'016cb2');
  near(rig.node('ExternalSpool').rotation.x,-10/90);
  near(rig.node('Spool1').rotation.x,0);
  const centre = ring => {
    const pos = tube.geometry.attributes.position, point = new Vector3();
    for (let j=0; j<8; j++) point.add(new Vector3().fromBufferAttribute(pos,ring*9+j));
    return tube.localToWorld(point.divideScalar(8)).multiplyScalar(1000);
  };
  const tip = world(rig.node('Toolhead')), plate = world(rig.node('Bed'));
  near(centre(0).distanceTo(tip),0);
  const end = tube.geometry.parameters.tubularSegments;
  assert.ok(centre(end).y > plate.y && centre(end).y < tip.y-100);
  p.jogExtruder();
  p.advance(3);
  rig.update();
  assert.equal(root.children.length,1);
  near(centre(end).y,plate.y,.5);
  assert.ok(tube.geometry.attributes.position.array.every(Number.isFinite));
  const copy = new Printer(spec);
  copy.restore(JSON.parse(JSON.stringify(p.snapshot())));
  assert.deepEqual(copy.strands,p.strands);
  p.move('X',145);
  p.advance(.1);
  rig.update();
  assert.ok(centre(0).y < tip.y-40);
  p.advance(1);
  p.move('Z',24);
  p.setColour(0,'#a00000');
  rig.update();
  const bounds = new Box3().setFromObject(tube,true);
  near(bounds.min.y*1000,world(rig.node('Bed')).y,.5);
  assert.ok(bounds.max.x*1000 < tip.x+10);
  assert.equal(tube.material.color.getHexString(),'016cb2');
  p.clearWaste();
  rig.update();
  assert.equal(root.children.length,0);
});

function feedingAt(gap) {
  const p = new Printer(spec);
  p.hotend = p.nozzle = 220;
  p.move('Z',gap);
  p.jogExtruder();
  return p;
}

test('P1P · a stationary first layer pools, while a sweep lays a flattened track fixed to the plate', async () => {
  const p = feedingAt(.2), rig = await bind(p);
  p.advance(3);
  const blob = p.strands[0].blobs[0];
  assert.equal(p.strands[0].blobs.length,1);
  near(4*Math.PI*blob.w**2*blob.h/3,10*Math.PI*.875**2);
  assert.ok(blob.w > blob.h && p.canClearPlate);
  p.move('X',108);
  p.jogExtruder();
  p.move('X',138);
  p.advance(.6);
  const line = p.strands[1];
  assert.equal(line.blobs.length,0);
  assert.ok(line.points.every(q => q.stuck && q.z === 55));
  assert.ok(line.points.at(-1).w > line.points.at(-1).h);
  p.move('Y',103);
  p.advance(.6);
  near(line.points.at(-1).z,25);
  near(line.points.at(-1).x,10);
  p.move('X',73);
  p.advance(2);
  assert.equal(p.strands.length,2);
  assert.equal(line.cold,line.points.length);
  assert.ok(line.points.every(q=>q.stuck));
  const frozen = structuredClone(line.points);
  p.move('X',210);
  p.move('Z',42);
  p.advance(.5);
  rig.update();
  assert.deepEqual(line.points,frozen);
  const root = rig.node('Manual extrusion');
  const bounds = new Box3().setFromObject(root,true);
  near(bounds.min.y*1000,world(rig.node('Bed')).y,.03);
  near(bounds.min.x*1000,-55,.1);
  for (const mesh of root.children) assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
  const restored = new Printer(spec);
  restored.restore(JSON.parse(JSON.stringify(p.snapshot())));
  assert.deepEqual(restored.strands,p.strands);
  p.clear();
  rig.update();
  assert.equal(root.children.length,0);
});

test('P1P · a fast sweep peels the warm tail, leaving the cooled prefix anchored', () => {
  const p = feedingAt(.2);
  p.move('X',168);
  p.advance(1);
  const s = p.strands[0];
  const old = structuredClone(s.points.slice(0,s.cold));
  const warm = s.points.at(-1);
  assert.ok(old.length && warm.stuck);
  p.move('X',214);
  p.advance(.16);
  assert.ok(warm.loose && !warm.stuck && warm.y > 1 && warm.x > 40);
  assert.ok(s.slip > 0);
  assert.deepEqual(s.points.slice(0,old.length),old);
  p.move('X',244);
  p.advance(1.4);
  assert.ok(s.points.at(-1).stuck && warm.loose);
  assert.ok(warm.y < 1.2 && s.points.some(q => Math.abs(q.z-55) > .5));
  assert.deepEqual(s.points.slice(0,old.length),old);
  near(p.reelTravel[p.reel],10);
});

test('P1P · an immediate tug after feeding can peel a bead, but waiting for cooling prevents it', () => {
  for (const wait of [0,.6]) {
    const p = feedingAt(.2);
    p.move('X',228);
    p.advance(2.5+wait);
    const end = p.strands[0].points.at(-1);
    p.move('X',238);
    p.advance(.02);
    assert.equal(end.stuck,wait > 0);
    assert.equal(end.x === 100,wait > 0);
  }
});

test('P1P · a button jog spanning the end of a feed finishes smoothly without peeling', () => {
  for (const start of [2.45,2.5]) {
    const p = feedingAt(.2);
    p.advance(start);
    p.jog('X',1);
    let last = 128;
    for (let i=0; i<18; i++) {
      p.advance(1/60);
      const x = p.axes.X.position;
      assert.ok(x >= last && x-last < 1);
      last = x;
    }
    near(last,138);
    const s = p.strands[0];
    assert.ok(s.resting && s.points.every(q => q.stuck));
    assert.ok(s.points.at(-1).x < 3);
  }
});

test('P1P · the LCD jogs during feed, and bed height determines contact', () => {
  const p = feedingAt(.2);
  p.panel.tabAt(1);
  p.panel.tap(182,24);
  for (let i=0; i<15; i++) p.advance(1/60);
  near(p.axes.X.position,138);
  assert.equal(p.panel.page,'controls');
  const s = p.strands[0];
  assert.ok(s.points.some(q => q.x>2 && q.x<8 && q.stuck));
  assert.ok(!s.points.some(q => q.loose));
  const prefix = structuredClone(s.points);
  p.move('Z',48);
  p.move('Y',83);
  p.advance(.5);
  assert.ok(p.feeding && !s.falling && s.landed < s.points.length);
  near(s.points.at(-1).y,48);
  near(s.points.at(-1).z,45);
  assert.deepEqual(s.points.slice(0,prefix.length),prefix);
  p.move('X',173);
  p.advance(.6);
  assert.equal(p.strands.length,1);
  assert.ok(s.points.some(q => q.y>0 && q.y<48 && q.x>10 && q.x<45));
  near(s.points.at(-1).x,45);
});

test('P1P · fresh starts purge once at the chute, deflect, fall, bounce and settle at the rear', async () => {
  const p = new Printer(spec),
    rig = await bind(p);
  p.setAms(false);
  p.toggle();
  p.advance(41);
  rig.update();
  assert.equal(p.status, 'Purging');
  near(world(rig.node('Toolhead')).z, -136, 0.02);
  assert.equal(p.layers.length, 0);
  assert.ok(rig.node('ExternalSpool').rotation.x < 0);
  assert.equal(rig.node('Spool1').rotation.x, 0);
  p.stop();
  const resumed = new Printer(spec);
  resumed.restore(p.snapshot());
  resumed.toggle();
  resumed.advance(2);
  const waste = resumed.waste[0];
  assert.equal(waste.slot, 0);
  near(waste.y, 310);
  resumed.advance(0.1);
  near(waste.y, 260, 2);
  resumed.advance(0.09);
  assert.ok(waste.z < -160 && waste.z > -194 && waste.y > 145 && waste.vz < 0);
  resumed.stop();
  resumed.advance(1);
  assert.ok(waste.resting && waste.z < -220);
  near(waste.y, 5);
  resumed.toggle();
  resumed.advance(5);
  assert.ok(resumed.layers.length > 0);
  assert.equal(resumed.waste.length, 1);
  resumed.clear();
  resumed.setAms(true);
  resumed.toggle();
  resumed.advance(65);
  assert.equal(resumed.waste.length, 2);
  assert.equal(resumed.waste[1].slot, 3);
});

test('P1P · a falling purge bumps the first curl, then both settle without overlapping', () => {
  const a = releaseWaste(0,0), b = releaseWaste(1,1);
  advanceWaste([a],1);
  const start = { ...a };
  assert.ok(a.resting);
  advanceWaste([a,b],1);
  assert.ok(a.resting && b.resting);
  assert.ok(Math.hypot(a.x-start.x,a.z-start.z) > .1);
  assert.ok(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z) >= 2*purge.radius-.05);
});

test('P1P · deleting the base of a pile wakes the curl above it on an idle machine', () => {
  const p = new Printer(spec);
  const lower = releaseWaste(0,0,p.filament);
  advanceWaste([lower],1);
  const upper = { ...lower, id:2, y:lower.y+2*purge.radius };
  p.waste = [lower,upper];
  p.removeCurl(lower);
  assert.ok(p.busy && !upper.resting);
  p.advance(1);
  assert.deepEqual(p.waste,[upper]);
  near(upper.y,purge.radius);
  assert.ok(upper.resting && !p.busy);
});

test('P1P · drag a curl during a time-lapse, lift it over the pile, then release it under gravity', () => {
  const p = new Printer(spec);
  p.toggle();
  p.advance(60);
  const curl = p.waste[0];
  const upper = { ...curl, id:2, y:curl.y+2*purge.radius };
  p.waste.push(upper);
  assert.ok(p.grabCurl(curl));
  p.moveCurl(20,7,-300);
  p.timeScale = 600;
  const elapsed = p.elapsed;
  p.advance(.04);
  assert.ok(p.printing && p.elapsed > elapsed);
  near(upper.y,purge.radius);
  near(curl.x,20);
  near(curl.y,7);
  near(curl.z,-300);
  p.moveCurl(20,35,-300);
  p.moveCurl(upper.x,35,upper.z);
  p.advance(.1);
  near(curl.y,35);
  near(upper.y,purge.radius);
  const restored = new Printer(spec);
  restored.restore(JSON.parse(JSON.stringify(p.snapshot())));
  restored.advance(.01);
  assert.ok(restored.waste[0].y < 35 && !restored.heldCurl);
  p.dropCurl();
  p.advance(.01);
  assert.ok(curl.resting && curl.y < 35 && p.printing);
  assert.ok(Math.hypot(curl.x-upper.x,curl.y-upper.y,curl.z-upper.z) > 2*purge.radius-.1);
});

test('P1P · a fast sweep pushes other curls, and lowering onto a curl cannot pin it through the mat', () => {
  const p = new Printer(spec);
  const a = releaseWaste(0,0,p.filament);
  advanceWaste([a],1);
  const b = { ...a, id:2, x:0 };
  p.waste = [a,b];
  p.grabCurl(a);
  p.moveCurl(40,7,b.z);
  p.advance(1);
  assert.ok(b.resting && b.x > 40);
  p.moveCurl(40,35,b.z);
  p.moveCurl(b.x,35,b.z);
  p.moveCurl(b.x,7,b.z);
  p.advance(1);
  assert.ok(b.resting && Math.abs(a.x-b.x) > 9);
  near(b.y,purge.radius);
  p.moveCurl(0,7,0);
  assert.ok(a.z <= -194-purge.radius);
  p.clearWaste();
  p.dropCurl();
  assert.ok(!p.heldCurl && !p.busy && !p.waste.length);
});

test('P1P · purge curls have individual inspection targets that follow deletion and clearing', async () => {
  const p = new Printer(spec), rig = await bind(p);
  p.toggle();
  p.advance(60);
  rig.update();
  assert.ok(p.printing);
  const curl = p.waste[0], object = rig.partMesh(curl);
  const ray = new Raycaster(new Vector3(curl.x,curl.y,curl.z-20).multiplyScalar(.001),new Vector3(0,0,1));
  ray.layers.enable(1);
  const hit = ray.intersectObject(object,true)[0];
  const target = controlFor(hit.object,rig.targets);
  assert.equal(target.kind,'purge');
  assert.equal(target.component,curl);
  assert.match(actionHint(target)[1],/inspect/);
  assert.match(actionHint(target)[1],/Drag/);
  assert.ok(object.geometry.boundingSphere.radius > 0);
  p.grabCurl(curl);
  p.moveCurl(50,16,-255);
  rig.update();
  near(world(object).x,50);
  near(world(object).y,16);
  near(world(object).z,-255);
  assert.equal(rig.targets.get(object),target);
  p.removeCurl(curl);
  assert.ok(!p.heldCurl);
  // A tool change can replace a deleted curl before the next render.
  const next = releaseWaste(1,1,p.filament);
  p.waste.push(next);
  rig.update();
  assert.ok(!rig.partMesh(curl) && !rig.targets.has(object) && !object.parent);
  const second = rig.partMesh(next);
  assert.equal(rig.targets.get(second).component,next);
  assert.ok(p.printing);
  p.clearWaste();
  rig.update();
  assert.ok(!rig.partMesh(next) && !rig.targets.has(second) && !second.parent);
});

test('P1P · panel navigation and touch share print controls, jog, temperature and settings', () => {
  const p = new Printer(spec),
    panel = p.panel;
  const press = (...keys) => keys.forEach(k => panel.press(k));
  press('Down', 'Right', 'OK', 'Up', 'Right', 'OK');
  assert.equal(p.hotend, 11);
  press('Down', 'Down', 'OK', 'Up', 'OK');
  assert.equal(p.mode, 2);
  panel.tap(179, 24);
  near(p.axes.X.position, 138);
  panel.tap(9, 39);
  press('Right', ...Array(5).fill('Down'), 'OK', 'OK', 'Down', 'OK');
  near(p.nozzleSize, 0.4);
  assert.equal(panel.nozzle, 2);
  panel.tap(8, 56);
  press('Right', 'Down', 'OK');
  assert.equal(panel.page, 'print');
  p.hotend = 220;
  press('OK');
  assert.ok(p.printing && panel.cached);
  press('Pause');
  assert.equal(p.printing, false);
  press('Pause');
  assert.equal(p.printing, true);
  press('Right', 'Right', 'OK', 'OK');
  assert.equal(p.started, false);
  assert.equal(p.printing, false);
});

test('P1P · account and WLAN show the local profile and remember disconnections', () => {
  const p = new Printer(spec);
  const panel = p.panel;
  panel.tabAt(2);
  for (const [i, name] of ['matvey', 'usefularts'].entries()) {
    assert.equal(panel.content.rows[i].detail, name + ' ›');
    panel.tap(50, 8 + 16 * i);
    assert.ok(panel.content.ink.some(line => line.s?.endsWith(name)));
    panel.press('OK');
  }
  const restored = new Printer(spec);
  restored.restore(p.snapshot());
  const settings = restored.panel;
  settings.tabAt(2);
  assert.equal(settings.content.rows[0].detail, 'Not logged in ›');
  assert.equal(settings.content.rows[1].detail, 'Offline ›');
  settings.tap(50, 8);
  settings.press('OK');
  assert.equal(settings.content.rows[0].detail, 'matvey ›');
  assert.equal(settings.content.rows[1].detail, 'usefularts ›');
});

test('P1P · all ten setting rows open, sleep wakes, SD and factory actions stay local', () => {
  const p = new Printer(spec),
    panel = p.panel;
  const pages = [
    'pair',
    'pair',
    'card',
    'device',
    'firmware',
    'accessories',
    'confirm',
    'sleep',
    'language',
    'confirm',
  ];
  for (const [i, page] of pages.entries()) {
    panel.tabAt(2);
    panel.press('Right');
    for (let j = 0; j < i; j++) panel.press('Down');
    panel.press('OK');
    assert.equal(panel.page, page);
    panel.press('Back');
    assert.equal(panel.row, i);
  }
  panel.asleep = true;
  panel.press('OK');
  assert.equal(panel.asleep, false);
  assert.equal(panel.page, 'settings');
  p.mode = 3;
  panel.press('OK');
  panel.press('OK');
  assert.equal(p.mode, 1);
  panel.tabAt(2);
  panel.tap(63, 39);
  panel.tap(141, 53);
  assert.equal(panel.inserted, false);
  panel.tap(141, 53);
  assert.equal(panel.inserted, true);
  panel.cached = true;
  panel.tap(65, 54);
  panel.press('OK');
  assert.equal(panel.cached, false);
});

test('P1P · Clear plate checks direct contact including the tab, overhangs and the bottom of a stack', async () => {
  const p = new Printer(spec), { parts } = p;
  const block = (position,offset = 0) => {
    const stock = { path:{piece:{top:12}}, boxes:[[offset,6,0,8,12,6]], spec:{length:8,height:12,width:6} };
    parts.create(stock,position,{x:0,y:0,z:0,w:1});
    return parts.items.at(-1);
  };
  const bottom = block([0,125,15]), upper = block([0,138,15]);
  const tab = block([0,125,148]), overhang = block([136,125,15],-12);
  const bench = block([0,0,365]);
  await parts.ready;
  const settle = () => {
    for (let i=0; i<180 && (parts.active || p.travel.size); i++) p.advance(1/60);
  };
  settle();
  assert.ok(p.onPlate(tab) && p.onPlate(overhang) && p.onPlate(bottom));
  assert.ok(!p.onPlate(upper) && !p.onPlate(bench));
  p.selectPrint(null);
  assert.equal(parts.items.length,5);
  p.clear();
  assert.deepEqual(parts.items.map(o => o.id),[upper.id,bench.id]);
  assert.ok(!p.canClearPlate && p.occupied);
  settle();
  assert.ok(p.onPlate(upper) && p.canClearPlate);
  p.jog('Z',1);
  p.jog('Z',1);
  settle();
  near(p.axes.Z.position,211);
  near(upper.position[1],105,.2);
  p.clear();
  assert.deepEqual(parts.items.map(o => o.id),[bench.id]);
  assert.ok(!p.occupied && !p.canClearPlate);
  near(p.axes.Z.position,211);
});

test('P1P · lowering Z stops before crushing a piece on the chassis floor', async () => {
  const p = new Printer(spec), rig = await bind(p), { parts } = p;
  parts.createScene = () => sceneContacts(rig.base,rig.base,parts,rig.update);
  parts.create({ bands:[14],palette:[p.filament],runs:[[0,1]],spec:{length:28,height:35,width:28} },
    [0,35,30],{x:0,y:0,z:0,w:1});
  await parts.ready;
  for (let i=0; i<160 && parts.active; i++) p.advance(1/60);
  const [part] = parts.items, y = part.position[1];
  p.move('Z',256);
  for (let i=0; i<120 && p.travel.size; i++) p.advance(1/60);
  assert.equal(p.travel.size,0);
  near(part.position[1],y,.1);
  near(316-p.axes.Z.position,y+35+19.5,.4);
  assert.ok(!p.canClearPlate && !p.occupied);
  p.move('Z',191);
  for (let i=0; i<120 && p.travel.size; i++) p.advance(1/60);
  near(p.axes.Z.position,191);
});

test('P1P · flex only releases a finished vase, preserving its bands, contacts and pose', async () => {
  const model = new Printer(spec), rig = await bind(model), { parts } = model;
  parts.createScene = () => sceneContacts(rig.base,rig.base,parts,rig.update);
  model.toggle();
  model.advance(80);
  model.liftPlate(50);
  assert.equal(model.plateLift,0);
  assert.ok(!parts.items.length);
  model.slot = 1;
  model.setMaterial('silk');
  model.advance(duration+200);
  rig.update();
  const plate = rig.node('Spring plate'), active = rig.node('Vase');
  const groups = active.geometry.groups.slice();
  const y = world(active).y;
  assert.ok(model.done && plate.visible && groups.length === 2);
  model.liftPlate(20);
  rig.update();
  assert.ok(world(active).y > y && active.rotation.x < 0);
  near(world(rig.node('Bed')).y,y);
  model.releasePlate();
  model.advance(.1);
  rig.update();
  near(world(active).y,y);
  assert.equal(parts.items.length,0);
  model.liftPlate(40);
  model.liftPlate(50);
  rig.update();
  assert.ok(!active.visible && !model.started && !model.done);
  assert.equal(parts.items.length,1);
  const [piece] = parts.items, loose = rig.partMesh(piece);
  assert.equal(controlFor(loose,rig.targets).component,piece);
  assert.deepEqual(loose.geometry.groups,groups);
  assert.ok(piece.stock.spec.material.includes('silk'));
  await parts.ready;
  for (let i=0; i<100; i++) model.advance(1/60);
  near(piece.position[1],y,.3);
  assert.ok(model.occupied && !plate.visible);
  model.toggle();
  assert.equal(model.printing,false);
  const grip = [0,76,28];
  const point = new Vector3(...grip).applyQuaternion(piece.rotation).add(new Vector3(...piece.position));
  parts.grab(piece,grip,point.toArray());
  parts.moveGrip([0,230,205]);
  for (let i=0; i<24; i++) model.advance(1/60);
  parts.moveGrip([0,115,395]);
  for (let i=0; i<48; i++) model.advance(1/60);
  parts.drop();
  for (let i=0; i<250 && parts.active; i++) model.advance(1/60);
  assert.ok(!parts.active && !model.occupied && piece.position[2] > 300);
  near(piece.position[1],0,.2);
  const copy = new Printer(spec);
  copy.restore(JSON.parse(JSON.stringify(model.snapshot())));
  assert.deepEqual(copy.parts.items[0].position,piece.position);
  assert.deepEqual(copy.parts.items[0].stock,piece.stock);
  model.toggle();
  assert.ok(model.printing);
  model.clear();
  assert.equal(parts.items[0],piece);
  parts.remove(piece);
  rig.update();
  assert.ok(!rig.targets.has(loose) && !loose.parent);
});

test('P1P · rear rocker cuts power and requires confirmation and reheat after recovery', async () => {
  const p = new Printer(spec), rig = await bind(p);
  const rocker = rig.node('PowerRocker');
  assert.equal(controlFor(rocker,rig.targets).kind,'mains');
  assert.equal(controlFor(rig.node('ChamberLight'),rig.targets).kind,'lamp');
  assert.equal(controlFor(rig.node('ChamberCamera'),rig.targets).kind,'camera');
  near(world(rocker).x,126.3,.02);
  near(world(rocker).y,65.7,.02);
  const onAngle = rocker.rotation.y;
  p.lamp = true;
  p.fan = 80;
  p.toggle();
  p.advance(140);
  rig.update();
  const {elapsed,hotend,heatbed,fanAngle} = p, tip = world(rig.node('Toolhead'));
  assert.ok(elapsed > 0 && p.printing);
  p.switchPower();
  p.panel.press('Pause');
  p.panel.tap(10,20);
  p.move('X',0);
  p.jogExtruder();
  p.toggle();
  p.advance(180);
  rig.update();
  assert.ok(!p.powered && !p.printing && !p.feeding && !p.lamp && p.panel.asleep);
  assert.ok(!rig.node('StillLCD').visible && rocker.rotation.y*onAngle < 0);
  assert.deepEqual([p.hotend,p.heatbed,p.fan,p.nozzle,p.bed],[0,0,0,25,25]);
  near(p.fanAngle,fanAngle);
  near(world(rig.node('Toolhead')).distanceTo(tip),0);
  near(p.elapsed,elapsed);
  const copy = new Printer(spec);
  copy.restore(JSON.parse(JSON.stringify(p.snapshot())));
  assert.ok(!copy.powered && copy.recovery);
  copy.switchPower();
  assert.ok(copy.powered && !copy.printing && copy.panel.page === 'confirm');
  copy.panel.press('OK');
  assert.ok(copy.printing && !copy.recovery && copy.warming > 0);
  assert.deepEqual([copy.hotend,copy.heatbed,copy.fan],[hotend,heatbed,80]);
  copy.advance(1);
  near(copy.elapsed,elapsed);
  copy.advance(copy.warming+1);
  near(copy.elapsed,elapsed+1);
});

test('P1P · the blower leaves with the wired cover, the nozzle and hotend fan stay put', async () => {
  const p = new Printer(spec), rig = await bind(p);
  const head = rig.node('Toolhead'), cover = rig.node('FrontCover'), blower = rig.node('Blower');
  const bounds = node => new Box3().setFromObject(node,true);
  assert.equal(controlFor(blower,rig.targets).kind,'cover');
  near(bounds(head).min.y*1000,316,.02);
  assert.ok(bounds(cover).max.y*1000 < 404.1);
  p.fan = 70;
  p.toggle();
  p.advance(120);
  rig.update();
  const tip = world(head), socket = world(rig.node('HotendFan')), front = world(blower);
  const { elapsed, fanAngle, hotFanAngle } = p;
  p.toggleCover();
  p.move('Y',0);
  p.advance(.7);
  rig.update();
  assert.ok(p.coverOff && !p.printing && p.motionLocked && !p.coverMoving);
  assert.ok(world(blower).distanceTo(front) > 60);
  assert.ok(rig.node('Fan lead').children[0].geometry.attributes.position.array.every(Number.isFinite));
  near(world(head).distanceTo(tip),0);
  near(world(rig.node('HotendFan')).distanceTo(socket),0);
  near(p.fanAngle,fanAngle);
  assert.notEqual(p.hotFanAngle,hotFanAngle);
  p.toggle();
  p.jogExtruder();
  assert.ok(!p.printing && !p.feeding);
  p.toggleCover();
  assert.ok(p.motionLocked);
  p.advance(.7);
  rig.update();
  near(world(blower).distanceTo(front),0);
  near(p.elapsed,elapsed);
  p.toggle();
  assert.ok(p.printing);
});

test('P1P · the PEI sheet has a slotted rear tab, stays on the bench and carries manual extrusion', async () => {
  const p = new Printer(spec), rig = await bind(p);
  const sheet = rig.node('SteelSheet'), coating = rig.node('Coating');
  assert.equal(controlFor(coating,rig.targets).kind,'sheet');
  const hits = z => new Raycaster(new Vector3(0,.2,(15+z)/1000),new Vector3(0,-1,0)).intersectObject(coating,true);
  assert.equal(hits(-130).length,0);
  assert.ok(hits(-133).length && hits(138).length);
  p.move('Z',.2);
  p.toggleSheet();
  assert.ok(!p.sheetOff && p.sheetError.includes('Lower bed'));
  p.hotend = p.nozzle = 220;
  p.jogExtruder();
  p.advance(3);
  p.move('Z',40);
  p.toggleSheet();
  p.advance(2);
  rig.update();
  assert.ok(p.sheetOff && !p.sheetMoving && p.strands[0].landed);
  assert.equal(rig.node('Manual extrusion').parent,sheet);
  near(world(sheet).y,.65);
  near(world(sheet).z,380);
  p.move('Z',200);
  p.toggle();
  p.jogExtruder();
  rig.update();
  near(world(sheet).y,.65);
  assert.ok(!p.feeding && !p.printing);
  p.toggleSheet();
  p.advance(2);
  rig.update();
  near(world(sheet).distanceTo(world(rig.node('Bed'))),0);
});

test('P1P · the monitoring view uses the left camera, samples a moving job and goes dark with mains off', async () => {
  const p = new Printer(spec), rig = await bind(p);
  const frames = [], viewports = [];
  let cleared = false;
  const renderer = {
    setSize() {},
    setViewport(...viewport) { viewports.push(viewport); },
    render(scene,camera) { frames.push(camera); },
    clear() { cleared = true; },
  };
  const monitor = resize => rig.monitor(renderer,rig.base,800,600,resize);
  p.toggle();
  monitor(true);
  monitor(false);
  assert.equal(frames.length,1);
  const [camera] = frames;
  assert.ok(camera.isPerspectiveCamera && camera.position.x<0 && camera.position.z>0);
  near(world(camera).distanceTo(world(rig.node('ChamberCamera'))),14);
  const centre = new Vector3(0,.235,0).sub(camera.position).normalize();
  assert.ok(camera.getWorldDirection(new Vector3()).dot(centre)>.999);
  camera.updateMatrixWorld();
  const ray = new Raycaster();
  for (const x of [-.75,0,.75]) {
    ray.setFromCamera(new Vector2(x,-.95),camera);
    assert.equal(ray.intersectObject(rig.node('ZBearing-151')).length,0);
  }
  assert.deepEqual(viewports,[[0,75,800,450],[0,0,800,600]]);
  p.lamp = true;
  monitor(false);
  assert.equal(frames.length,2);
  p.switchPower();
  monitor(false);
  assert.ok(cleared && frames.length===2);
});
