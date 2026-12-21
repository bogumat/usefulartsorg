import { modelPath } from '../tools/build/catalogue.js';
import { sceneContacts } from '../engine/physics/scene-contacts.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Box3, BoxGeometry, Mesh, GLTFLoader, Group, MeshoptDecoder, OrthographicCamera, Raycaster, Vector3 } from '../engine/rendering/three.js';
import { definitions } from '../tools/build/definitions.js';
import { Axis, Motor, leadscrew, spindle, rotation, travel, tau } from '../engine/mechanics/mechanics.js';
import { controlFor, actionHint, shouldActivate } from '../engine/interactions/interactions.js';
import { Block, Bar } from '../engine/materials/stock.js';
import { Machine } from '../engine/mechanics/machine.js';
import { bindMachine } from '../engine/mechanics/bindings.js';
import { liftPart } from '../engine/interactions/part-inspection.js';
import { saveSession, restoreSession } from '../website/workshop/session.js';

const cuttingMachines = Object.entries(definitions).filter(([, spec]) => spec.process);
const mill = definitions['sherline-5400'], lathe = definitions['unimat-3'];
const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a-b) <= tolerance, a + ' vs ' + b);
function withCutter(spec) {
  const model = new Machine(spec);
  if (!model.tool) model.changeTool(spec.process.tools[0]);
  return model;
}
function sample(model) {
  model.sampleCut();
  for (let i = 0; i < 360; i++) model.advance(1/60);
  assert.equal(model.running, false);
  assert.ok(model.stock.volume > 0);
}

test('a new leadscrew uses its own pitch, divisions, limits and zero', () => {
  const axis = new Axis(leadscrew('V', 'Slide', [-1.78, 3.09], 2, travel('s','x'), rotation('w','z'), 20));
  axis.moveTo(2);
  near(axis.angle, tau);
  axis.zero();
  near(axis.position, 2);
  near(axis.reading, 0);
  axis.moveTo(200);
  near(axis.position, 3);
  near(axis.reading, 1);
  axis.moveTo(-200);
  near(axis.position, -1.7);
});

test('CNC jogs in full steps and preserves the fractional dial position in manual mode', () => {
  const model = new Machine(mill), { X } = model.axes;
  near(X.increment, .0254);
  model.setCnc(true);
  near(X.increment, .00635);
  model.jogSteps = 1;
  model.jog('X', 1);
  model.advance(.01);
  near(X.angle, tau / 200);
  assert.equal(model.feeding, false);
  model.zero();
  model.jogSteps = 20;
  model.jog('X', 1);
  model.jog('X', 1);
  model.advance(1);
  near(X.reading, .254);
  model.setCnc(false);
  near(X.position, .26035);
  model.jog('X', -1);
  near(X.reading, .254 - 1.27);
  model.reset();
  near(X.position, 0);
  near(X.reading, 0);
  const other = new Machine(lathe);
  other.setCnc(true);
  assert.equal(other.cnc, false);
});

test('CNC moves stop at clamps, on interruption and when removing the motors', () => {
  const model = withCutter(mill);
  model.setCnc(true);
  model.command('X', 40);
  model.advance(.1);
  near(model.position.X, .6, .00635);
  assert.ok(model.feeding);
  model.stop();
  const stopped = model.position;
  model.advance(.5);
  assert.deepEqual(model.position, stopped);
  model.move('Y', 20);
  model.command('X', 40);
  for (let i = 0; i < 400; i++) model.advance(1/60);
  assert.match(model.message, /clamp/);
  assert.ok(model.position.X < 30.3);
  assert.equal(model.feeding, false);
  model.command('X', 0);
  model.setCnc(false);
  const manual = model.position;
  model.advance(1);
  assert.equal(model.busy, false);
  assert.deepEqual(model.position, manual);
});

test('CNC feeds cut the same workpiece and manual mode retains the pass and undo', () => {
  const model = withCutter(mill);
  model.setCnc(true);
  model.toggle();
  model.jog('Z', -1);
  model.advance(.1);
  near(model.axes.Z.reading, .508 - .2, .00635);
  for (let i = 0; i < 60; i++) model.advance(1/60);
  const plunge = model.stock.volume;
  assert.ok(plunge > 0);
  model.jog('X', 1);
  for (let i = 0; i < 60; i++) model.advance(1/60);
  const volume = model.stock.volume;
  assert.ok(volume > plunge);
  model.setCnc(false);
  assert.equal(model.running, false);
  assert.equal(model.stock.volume, volume);
  model.undo();
  assert.equal(model.stock.volume, 0);
});

for (const spec of [mill, lathe]) {
  test(spec.asset + ' · stopped cutters touch the blank between samples without recording a cut', () => {
    for (const tool of spec.process.tools) {
      const model = new Machine(spec), { stock } = model;
      const depth = model.axes[spec.process.depth];
      model.changeTool(tool);
      if (spec === mill) {
        model.move('X', .12);
        model.move('Y', .14);
      } else model.move('Z', .14);
      const field = stock.field.slice();
      model.jog(depth.spec.id, -1);
      near(depth.reading, 0);
      model.zero();
      model.move(depth.spec.id, depth.spec.limits[0]);
      model.advance(.1);
      near(depth.reading, 0);
      assert.match(model.message, /Tool contact/);
      model.jog(depth.spec.id, 1);
      near(depth.reading, depth.spec.pitch);
      assert.equal(model.message, '');
      assert.deepEqual(stock.field, field);
      assert.equal(stock.revision, 0);
      assert.equal(stock.previous, null);
      assert.equal(stock.history.length, 0);
      assert.equal(model.chips.count, 0);
      assert.equal(model.parts.items.length, 0);
    }
  });

  test(spec.asset + ' · stopped tools can re-enter a cut but hit its floor and walls, even during coast', () => {
    for (const tool of spec.process.tools) {
      const model = new Machine(spec), { stock } = model;
      const depth = model.axes[spec.process.depth], feed = model.axes[spec === mill ? 'X' : 'Z'];
      model.changeTool(tool);
      model.toggle();
      model.advance(.3);
      model.move(depth.spec.id, depth.position - 2.5);
      model.advance(.05);
      const floor = depth.position, centre = feed.position;
      const field = stock.field.slice(), volume = stock.volume, revision = stock.revision;
      model.toggle();
      assert.ok(model.drive.rpm > 0 && !model.drive.enabled);
      model.move(depth.spec.id, floor - 2);
      near(depth.position, floor);
      model.retract();
      model.advance(3);
      model.move(depth.spec.id, floor - 2);
      near(depth.position, floor);
      model.move(feed.spec.id, centre + 10);
      near(feed.position, centre, stock.dx + 1e-6);
      assert.match(model.message, /Tool contact/);
      assert.deepEqual(stock.field, field);
      assert.equal(stock.volume, volume);
      assert.equal(stock.revision, revision);
      assert.equal(stock.history.length, 1);
    }
  });
}

test('long moves cannot pass through either side of a block or the end of a bar', () => {
  for (const [id, half] of [['X',42], ['Y',26]]) {
    for (const sign of [-1, 1]) {
      const model = withCutter(mill), axis = model.axes[id];
      model.move(id, sign * 60);
      model.move('Z', -85);
      model.move(id, -sign * 60);
      const gap = sign * axis.position - half - model.tool.radius;
      assert.ok(gap >= 0 && gap < axis.increment);
      assert.equal(model.stock.volume, 0);
      model.move(id, sign * 60);
      near(axis.position, sign * 60, axis.increment);
    }
  }
  const model = new Machine(lathe);
  model.move('Z', 60);
  model.move('X', 8);
  model.move('Z', -20);
  const gap = model.process.point(model.position).x - model.stock.length;
  near(gap, 3 * Math.tan(40 * Math.PI/180), model.axes.Z.increment);
  assert.ok(model.tool.profile(gap) >= 3);
  assert.equal(model.stock.volume, 0);
});

test('an unpowered CNC feed stops on the last safe step and never resumes on power-up', () => {
  const model = withCutter(mill), { Z } = model.axes;
  model.setCnc(true);
  model.command('Z', -95);
  model.advance(4);
  const gap = model.process.point(model.position).y - model.stock.spec.height;
  assert.ok(gap >= 0 && gap < Z.increment);
  assert.equal(model.feeding, false);
  assert.match(model.message, /Tool contact/);
  model.toggle();
  model.advance(.3);
  assert.equal(model.stock.volume, 0);
  model.command('Z', -81);
  model.advance(1);
  assert.ok(model.stock.volume > 0);
});

test('a stopped cutter fits through a milled opening from either face, and cannot cross its wall', () => {
  const model = withCutter(mill);
  model.toggle();
  model.advance(.1);
  model.move('Z', -95);
  model.advance(.1);
  model.stop();
  const volume = model.stock.volume;
  for (let i = 0; i < 2; i++) {
    model.flipStock();
    model.advance(1);
    model.move('Z', -95);
    near(model.process.point(model.position, model.axes.Z.increment).y, 0);
    model.move('X', 20);
    near(model.position.X, 0, model.stock.dx);
    assert.equal(model.stock.volume, volume);
  }
});

test('older sessions and a power cut before the next frame cannot leave an embedded tool', () => {
  for (const spec of [lathe, mill]) {
    const model = withCutter(spec), depth = model.axes[spec.process.depth];
    depth.moveTo(depth.position - 3);
    const copy = reloadStock(model);
    near(copy.axes[spec.process.depth].reading, 0);
    assert.equal(copy.stock.volume, 0);
    copy.toggle();
    copy.advance(.1);
    copy.move(spec.process.depth, depth.position);
    copy.stop();
    near(copy.axes[spec.process.depth].reading, 0);
    copy.load(null);
    copy.move(spec.process.depth, depth.position);
    near(copy.position[spec.process.depth], depth.position);
  }
});

test('variable and stepped drives have separate speed constraints and inertial response', () => {
  const variable = new Motor(mill.motors[0]), stepped = new Motor(lathe.motors[0]);
  variable.setSpeed(3000);
  stepped.setSpeed(900);
  assert.equal(variable.target, 2800);
  assert.equal(stepped.target, 920);
  variable.enabled = true;
  variable.advance(.12);
  const rpm = variable.rpm;
  assert.ok(rpm > 0 && rpm < variable.target);
  variable.enabled = false;
  variable.advance(.1);
  assert.ok(variable.rpm > 0 && variable.rpm < rpm);
  assert.equal(stepped.rpm, 0);
  assert.throws(() => new Motor(spindle({ initial: 200 })), /Invalid motor/);
  assert.throws(() => new Machine({ ...mill, axes: [...mill.axes, mill.axes[0]] }), /Duplicate/);
});

for (const [id, spec] of cuttingMachines) {
  for (const tool of spec.process.tools) {
    test(id + ' · ' + tool.name + ' cuts, retracts and undoes a complete pass', () => {
      const model = new Machine(spec);
      model.changeTool(tool);
      const initial = model.stock.field.slice();
      sample(model);
      assert.equal(model.stock.history.length, 1);
      assert.ok(model.chips.count > 0);
      assert.equal(model.chips.airborne, 0);
      assert.ok(model.stock.field.some((n, i) => n < initial[i]));
      near(model.axes[spec.process.depth].reading, .5, .02);
      model.reset();
      assert.equal(model.chips.count, 0);
      assert.ok(model.stock.volume > 0);
      model.undo();
      assert.deepEqual(model.stock.field, initial);
      assert.equal(model.stock.volume, 0);
    });
  }
  test(id + ' · spinning in air and retracing a cleared pass produce no chips', () => {
    const model = withCutter(spec);
    model.toggle();
    model.advance(.4);
    assert.equal(model.chips.count, 0);
    model.stop();
    sample(model);
    const surface = model.stock.field.slice(), volume = model.stock.volume;
    model.chips.clear();
    assert.deepEqual(model.stock.field, surface);
    assert.equal(model.stock.volume, volume);
    model.sampleCut();
    for (let frame=0; frame<360; frame++) {
      model.advance(1/60);
      assert.equal(model.chips.count, 0);
    }
    assert.equal(model.stock.history.length, 1);
    model.undo();
    assert.equal(model.stock.volume, 0);
  });

  // This fixture exercises the table of a mill or saddle of a lathe.
  // Select the process by its stock geometry, independent of machine identity.
  const contact = spec.process.stock === Block ? { support: 0, feed: 'X' }
    : spec.process.stock === Bar ? { support: 1, feed: 'Z' } : null;
  if (contact && spec.process.chips) test(id + ' · chips fall after power stops and follow the supporting slide', () => {
    const model = withCutter(spec);
    const depth = model.axes[spec.process.depth];
    model.advance(.02);
    assert.equal(model.chips.count, 0);
    model.toggle();
    model.advance(.05);
    model.move(depth.spec.id, depth.position - 2);
    model.advance(1/120);
    model.stop();
    assert.ok(model.chips.airborne && model.busy);
    const chip = model.chips.particles[0], up = chip.vy;
    model.advance(1/120);
    assert.ok(chip.vy < up);
    for (let i=0; i<120; i++) model.advance(1/60);
    assert.ok(!model.busy);
    const landed = model.chips.particles.find(p => p.support === contact.support);
    assert.ok(landed);
    const x = landed.x;
    const feed = model.axes[contact.feed];
    const cutDepth = depth.position;
    model.retract();
    model.jog(feed.spec.id, 1);
    model.advance(.02);
    near(landed.x - x, feed.spec.pitch * feed.spec.slide.sign);
    const oldChips = model.chips.count;
    model.toggle();
    model.advance(.05);
    model.move(depth.spec.id, cutDepth);
    model.advance(.05);
    assert.ok(model.chips.count > oldChips);
    model.undo();
    assert.equal(model.chips.count, oldChips);
    model.load(null);
    assert.equal(model.chips.count, 0);
  });

  test(id + ' · only secured, powered motion cuts. Releasing work stops the drive', () => {
    const model = withCutter(spec);
    const depth = model.axes[spec.process.depth];
    const target = depth.position - 2;
    model.move(depth.spec.id, target);
    model.advance(.1);
    near(depth.reading, 0);
    assert.match(model.message, /contact/i);
    assert.equal(model.stock.volume, 0);
    model.toggle();
    model.advance(.1);
    assert.equal(model.stock.volume, 0);
    model.move(depth.spec.id, target);
    model.advance(.1);
    assert.ok(model.stock.volume > 0);
    model.setFixture(1, true);
    assert.equal(model.running, false);
    model.toggle();
    assert.equal(model.running, false);
    model.advance(1);
    assert.equal(model.fixture.value, 1);
    model.setFixture(0, true);
    model.toggle();
    assert.equal(model.running, false);
    model.advance(1);
    model.toggle();
    assert.equal(model.running, true);
    model.load(null);
    assert.equal(model.running, false);
    assert.equal(model.stock, null);
    model.load(spec.process.blank);
    assert.equal(model.stock.volume, 0);
  });

  test(id + ' · session restores the blank, tool, datum and undo, with motor stopped', () => {
    const memory = new Map();
    globalThis.sessionStorage = { getItem: k => memory.get(k) ?? null, setItem: (k,v) => memory.set(k,v) };
    try {
      const model = new Machine(spec);
      model.load({ ...model.blank, material: 'Copper' });
      model.changeTool(spec.process.tools[1]);
      if (spec.cnc) model.setCnc(true);
      sample(model);
      if (model.cnc) {
        model.jogSteps = 1;
        model.jog('Y', 1);
        model.advance(.1);
      }
      model.zero();
      if (model.slides.tailstock) {
        const slide = model.slides.tailstock;
        model.toggleClamp(slide, false);
        model.moveSlide(slide, 130);
        model.toggleClamp(slide, false);
      }
      model.toggle();
      saveSession(id, model);
      const restored = restoreSession(id, spec);
      assert.equal(restored.running, false);
      assert.equal(restored.cnc, model.cnc);
      assert.equal(restored.feeding, false);
      near(restored.axes.X.reading, 0);
      assert.deepEqual(restored.position, model.position);
      near(restored.axes.Z.reading, 0);
      assert.equal(restored.tool, model.tool);
      assert.deepEqual(restored.stock.field, model.stock.field);
      assert.deepEqual(restored.blank, model.blank);
      assert.equal(restored.stock.volume, model.stock.volume);
      if (model.slides.tailstock) {
        const slide = restored.slides.tailstock;
        near(slide.position, 130);
        assert.ok(slide.secured);
        restored.toggleClamp(slide);
        saveSession(id, restored);
        const loose = restoreSession(id, spec).slides.tailstock;
        near(loose.position, 130);
        assert.ok(loose.released);
      }
      restored.undo();
      assert.equal(restored.stock.volume, 0);
      assert.equal(restoreSession(id+'other', spec).stock.volume, 0);
    } finally { delete globalThis.sessionStorage; }
  });
}

// Parse the real CAD hierarchies without a WebGL context. Textures are irrelevant
// for checking the motion and tool positions but GLTFLoader needs a bitmap decoder.
async function bind(model) {
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
  const file = await readFile(modelPath(model.spec.asset));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  return bindMachine(scene, model);
}
const bounds = object => new Box3().setFromObject(object, true);

test('CNC, cabinet and open views share bounded, material-specific chip batches', async () => {
  for (const spec of [mill, lathe]) {
    const model = withCutter(spec), rig = await bind(model);
    if (spec.cnc) model.setCnc(true);
    else rig.showCabinet(true);
    let previous;
    for (const material of ['Brass','Copper','Aluminium','Acetal']) {
      model.load({ ...model.blank, material });
      sample(model);
      rig.update();
      const root = rig.node('Swarf');
      assert.ok(root.visible);
      assert.equal(root.children.length, 4);
      const curls = root.children.slice(0,3);
      assert.ok(curls.every(batch => batch.isInstancedMesh && batch.count <= model.chips.profile.capacity));
      assert.equal(curls.reduce((sum,batch) => sum + batch.count,0), model.chips.count);
      const colour = curls[0].material.color.getHex();
      assert.notEqual(colour, previous);
      previous = colour;
      const count = model.chips.count;
      if (spec.cnc) model.setCnc(!model.cnc);
      else rig.showCabinet(!model.chips.tray);
      rig.update();
      assert.equal(model.chips.count, count);
      model.undo();
      rig.update();
      assert.ok(!root.visible);
    }
  }
});

test('8540 housings stay on their mounts while the three rear wheels drive the axes', async () => {
  const model = new Machine(mill), rig = await bind(model);
  const axes = Object.values(model.axes);
  const original = axes.map(axis => rig.node(axis.spec.wheel.node).position.clone());
  model.setCnc(true);
  rig.update();
  near(bounds(rig.node('WheelZ_grip')).max.y * 1000, 527.05, .05);
  for (const axis of axes) {
    const { id, wheel, pitch } = axis.spec;
    const motor = rig.node('Stepper' + id), dial = rig.node(wheel.node);
    assert.ok(motor.visible);
    assert.equal(motor.parent.name, id === 'X' ? 'Table' : 'Base');
    near((dial.position[wheel.axis] - motor.position[wheel.axis]) * 1000, 123.82);
    assert.equal(rig.node(mill.cnc.axes[id].bearing).visible, false);
    assert.equal(controlFor(rig.node(wheel.node + '_grip'), rig.targets).component, axis);
    const plug = rig.node('DIN ' + id);
    assert.equal(plug.parent, rig.node('Controller'));
    const encoder = rig.node('Encoder' + id);
    assert.equal(rig.targets.get(encoder).component, axis);
    const dialAngle = encoder.rotation.z;
    const rotation = dial.quaternion.clone(), housing = motor.quaternion.clone();
    const before = motor.getWorldPosition(new Vector3());
    model.command(id, axis.position + pitch * .25);
    model.advance(.2);
    rig.update();
    near(rotation.angleTo(dial.quaternion), tau / 4);
    near(encoder.rotation.z - dialAngle, -tau / 4);
    near(housing.angleTo(motor.quaternion), 0);
    const shift = motor.getWorldPosition(new Vector3()).sub(before);
    near(shift.x * 1000, id === 'X' ? -pitch * .25 : 0);
    near(shift.y, 0);
    near(shift.z, 0);
  }
  model.setCnc(false);
  rig.update();
  assert.equal(rig.node('CNC electronics').visible, false);
  for (const [i, axis] of axes.entries()) {
    const { id, wheel } = axis.spec;
    assert.equal(rig.node('Stepper' + id).visible, false);
    assert.ok(rig.node(mill.cnc.axes[id].bearing).visible);
    assert.ok(rig.node(wheel.node).position.equals(original[i]));
    assert.ok(rig.node(wheel.node).scale.equals(new Vector3(1, 1, 1)));
  }
});

test('CNC cables remain seated and clear the bench throughout table travel', async () => {
  const model = new Machine(mill);
  model.load(null);
  model.setCnc(true);
  const rig = await bind(model);
  const world = part => part.getWorldPosition(new Vector3());
  const ends = Object.keys(mill.cnc.axes).map(id => {
    const outlet = rig.node('Stepper' + id).getObjectByName('Outlet');
    const plug = rig.node('DIN ' + id).getObjectByName('Strain relief');
    return { id, outlet, plug, anchor: world(plug), cable: rig.node('Lead' + id) };
  });
  for (const x of [-110,0,110]) for (const y of [-64,0,64]) {
    model.move('X', x);
    model.move('Y', y);
    rig.update();
    for (const { id, outlet, plug, anchor, cable } of ends) {
      const { tubularSegments, radialSegments } = cable.geometry.parameters;
      const position = cable.geometry.attributes.position;
      const centre = ring => {
        const sum = new Vector3();
        for (let i=0; i<radialSegments; i++)
          sum.add(new Vector3().fromBufferAttribute(position, ring*(radialSegments+1)+i));
        return cable.localToWorld(sum.divideScalar(radialSegments));
      };
      near(centre(0).distanceTo(world(outlet)), 0);
      near(centre(tubularSegments).distanceTo(anchor), 0);
      near(world(plug).distanceTo(anchor), 0);
      assert.ok(bounds(cable).min.y >= 0);
      if (id === 'X') {
        let length = 0;
        for (let i=1; i<=tubularSegments; i++) length += centre(i).distanceTo(centre(i-1));
        near(length * 1000, mill.cnc.axes.X.length, 1);
      }
    }
  }
});

test('CNC controller exposes the USB pairs and dials through an opaque printed face', async () => {
  const model = new Machine(mill);
  model.setCnc(true);
  const rig = await bind(model), frame = rig.node('Controller'), face = rig.node('Controller face');
  const n = new Vector3(0,0,1).transformDirection(face.matrixWorld);
  function surface(x, y) {
    const origin = face.localToWorld(new Vector3(x,y,100));
    const hit = new Raycaster(origin, n.clone().negate()).intersectObject(frame)[0];
    assert.equal(hit.object.material.transparent, false);
    return hit.object;
  }
  assert.equal(surface(50.6,30).parent.name, 'USB 3');
  assert.equal(surface(68.5,37).parent.name, 'USB 2');
  const screen = controlFor(surface(-35,23), rig.targets);
  assert.equal(screen.kind, 'cncScreen');
  assert.equal(screen.component, model.usb);
  const stick = rig.node('USB stick');
  const inserted = stick.position.clone();
  const stickHit = controlFor(surface(50.6,36.7), rig.targets);
  assert.equal(stickHit.kind, 'usbStick');
  assert.match(actionHint(stickHit)[1], /eject/);
  model.usb.toggle();
  model.advance(model.usb.plug.spec.duration / 4);
  rig.update();
  const pull = stick.position.clone().sub(inserted);
  near(pull.length(), 20);
  near(pull.normalize().dot(new Vector3(0,0,1).applyQuaternion(face.quaternion)), 1);
  model.advance(1);
  rig.update();
  assert.ok(stick.position.x > 104);
  near(bounds(stick).min.y, 0, .0001);
  const port = controlFor(surface(50.6,36.7), rig.targets);
  assert.equal(port.kind, 'usbPort');
  assert.match(actionHint(port)[1], /insert/);
  port.component.toggle();
  model.advance(1);
  rig.update();
  near(stick.position.distanceTo(inserted), 0);
  const lid = surface(32,32); // The Ethernet jack is behind solid plastic.
  assert.equal(lid.parent.name, 'Faceplate');
  assert.ok(lid.geometry.attributes.uv);
  for (const [i, id] of ['X','Y','Z'].entries()) {
    const hit = controlFor(surface((i-1)*65,-36), rig.targets);
    assert.equal(hit.kind, 'encoder');
    assert.equal(hit.component, model.axes[id]);
    assert.match(actionHint(hit)[0], new RegExp(id));
  }
  model.move('X', 25.4);
  assert.equal(model.axes.X.display(false), '25.400');
  assert.equal(model.axes.X.display(true), '1.0000');
  model.zero();
  assert.equal(model.axes.X.display(false), '0.000');
});

for (const [id, spec] of cuttingMachines) {
  test(id + ' · every interactive assembly maps its own meshes to a contextual hint', async () => {
    const model = new Machine(spec);
    const rig = await bind(model);
    for (const [part, action] of rig.targets) {
      let match = false;
      part.traverse(child => {
        if (child.isMesh && controlFor(child, rig.targets) === action) match = true;
      });
      assert.ok(match, part.name + ' must own a pickable mesh');
      const modes = action.kind === 'power' ? action.component.spec.positions : null;
      for (const { mode } of modes ?? [{}]) {
        const [title, instruction] = actionHint({ ...action, mode });
        assert.ok(title && instruction, part.name);
      }
    }
    assert.equal(controlFor(rig.node('Tooling'), rig.targets), undefined);
    const grip = [...rig.targets.values()].find(action => action.kind === 'grip');
    assert.match(actionHint(grip)[1], /release/);
    model.setFixture(1);
    assert.match(actionHint(grip)[1], /clamp/);
    if (spec.fixture.removable) {
      model.load(null);
      rig.update();
      assert.ok(!rig.targets.has(grip.object));
      model.load(spec.process.blank);
      rig.update();
      assert.ok([...rig.targets.values()].some(a => a.kind === 'grip' && a !== grip));
    }
  });

  test(id + ' · every model wheel turns in the intended direction and moves the correct slide', async () => {
    const model = new Machine(spec);
    const rig = await bind(model);
    for (const axis of Object.values(model.axes)) {
      const { id, wheel, slide, pitch } = axis.spec;
      const handle = rig.node(wheel.node);
      const initial = handle.quaternion.clone();
      const part = rig.node(slide.node);
      const start = part.position[slide.axis];
      model.move(id, axis.position + pitch * .2);
      rig.update();
      const delta = initial.invert().multiply(handle.quaternion);
      near(delta[wheel.axis], Math.sin(.1 * tau) * wheel.sign);
      near((part.position[slide.axis] - start) * 1000, pitch * .2 * slide.sign);
    }
    model.reset();
    rig.update();
    if (spec === mill) {
      const stock = bounds(rig.node('Brass blank'));
      for (const tool of spec.process.tools) {
        model.changeTool(tool);
        rig.update();
        near((bounds(rig.node('Tooling')).min.y - stock.max.y) * 1000, .508, .02);
      }
    } else if (spec === lathe) {
      model.load({ ...model.blank, diameter: 28 });
      rig.update();
      for (const jaw of spec.fixture.jaws) near(rig.node(jaw).position.length(), .014);
      model.setFixture(1);
      rig.update();
      for (const jaw of spec.fixture.jaws) near(rig.node(jaw).position.length(), .0185);
      rig.showCabinet(true);
      for (const panel of Object.values(model.panels)) panel.set(0, true);
      model.advance(1);
      rig.update();
      const left = bounds(rig.node('LeftDoor')), right = bounds(rig.node('RightDoor'));
      near(left.max.x, -.001, .0001);
      near(right.min.x, .001, .0001);
      near(bounds(rig.node('Lid')).max.y, .394, .001);
      model.panels.Left.set(1);
      rig.update();
      assert.ok(bounds(rig.node('LeftDoor')).min.x < -.5);
      near(bounds(rig.node('RightDoor')).min.x, .001, .0001);
    }
  });
}

test('touch previews, drags and cancelled pointers do not trigger a click', () => {
  const start = { pointerType: 'touch', timeStamp: 10 };
  const end = { type: 'pointerup', timeStamp: 160 };
  assert.ok(shouldActivate(start, end, false));
  assert.ok(!shouldActivate(start, end, true));
  assert.ok(!shouldActivate(start, { ...end, type: 'lostpointercapture' }, false));
  assert.ok(!shouldActivate(start, { ...end, timeStamp: 410 }, false));
  assert.ok(shouldActivate({ ...start, pointerType: 'mouse' }, { ...end, timeStamp: 600 }, false));
});

test('Unimat prompts follow the clamp, door and selected belt', async () => {
  const model = new Machine(lathe);
  const rig = await bind(model);
  const prompt = (name, mode) => actionHint({ ...controlFor(rig.node(name), rig.targets), mode })[1];
  assert.match(prompt('Rocker', 'slow'), /920 RPM/);
  model.drive.setBelt('BC·2');
  assert.match(prompt('Rocker', 'slow'), /350 RPM/);
  assert.match(prompt('Rocker', 'fast'), /560 RPM/);
  assert.match(prompt('Rocker', 'off'), /stop/);
  assert.match(prompt('LeftDoor'), /close/);
  model.panels.Left.set(0);
  assert.match(prompt('LeftDoor'), /open/);
  assert.match(prompt('Tailstock bolt'), /unbolt/);
  model.toggleClamp(model.slides.tailstock, false);
  assert.match(prompt('Tailstock bolt'), /tighten/);
  assert.match(prompt('Tailstock'), /Drag/);
  assert.match(prompt('TailWheel'), /feed/);
});

test('open cabinet leaves every handwheel, the rocker and the clamp accessible from its preset camera', async () => {
  const model = new Machine(lathe);
  const rig = await bind(model);
  const { root, camera } = lathe.enclosure;
  const [az, el] = camera.map(angle => angle * tau / 360);
  const eye = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  rig.showCabinet(true);
  rig.update();
  const controls = ['CrossWheel', 'LeadWheel', 'TailWheel', 'Rocker', 'Tailstock bolt'];
  for (const name of controls) {
    const part = rig.node(name);
    assert.ok(rig.targets.has(part), name + ' needs a control');
    const origin = part.getWorldPosition(new Vector3()).addScaledVector(eye, 2);
    const ray = new Raycaster(origin, eye.clone().negate());
    let hit = ray.intersectObject(rig.node(root))[0]?.object;
    while (hit && !rig.targets.has(hit)) hit = hit.parent;
    assert.equal(hit?.name, name);
  }
  model.panels.Left.set(.3);
  rig.update();
  const pose = rig.node('LeftSide').quaternion.clone();
  rig.update(1);
  rig.update(.5);
  rig.update();
  near(rig.node('LeftSide').quaternion.angleTo(pose), 0);
  near(model.panels.Left.value, .3);
  model.panels.Right.set(0);
  rig.showCabinet(true, { closeUp: true });
  rig.update();
  assert.ok(bounds(rig.node('LeftDoor')).min.x < -.5);
  assert.ok(bounds(rig.node('RightDoor')).max.x > .5);
  const door = rig.targets.get(rig.node('RightDoor')).component;
  assert.equal(door.target, 1);
  door.set(.6);
  rig.showCabinet(true);
  rig.update();
  near(rig.node('LeftSide').quaternion.angleTo(pose), 0);
  near(model.panels.Right.value, .6);
});

test('Unimat clamp moves the socket head and releases the whole tailstock independently of Q', async () => {
  const model = new Machine(lathe);
  const rig = await bind(model);
  const slide = model.slides.tailstock;
  const bolt = rig.node('Tailstock bolt');
  const x = name => {
    const node = rig.node(name);
    return node.getWorldPosition(node.position.clone()).x * 1000;
  };
  assert.equal(rig.targets.get(bolt).kind, 'bolt');
  assert.equal(rig.targets.get(rig.node('Tailstock')).kind, 'slide');
  assert.equal(rig.targets.get(rig.node('TailWheel')).kind, 'axis');
  model.move('Q', 4);
  rig.update();
  const height = bolt.position.y;
  const parts = ['Tailstock', 'Tailstock bolt', 'Quill', 'TailWheel'];
  const start = parts.map(x);
  model.moveSlide(slide, 130);
  near(slide.position, 186.3);
  model.toggleClamp(slide);
  model.advance(1);
  model.moveSlide(slide, 130);
  rig.update();
  near(bolt.position.y - height, .0024);
  near(bolt.rotation.y, tau * 1.75);
  parts.forEach((name, i) => near(x(name) - start[i], -56.3));
  near(model.position.Q, 4);
  model.toggleClamp(slide);
  model.advance(1);
  model.moveSlide(slide, 160);
  model.move('Q', 9);
  rig.update();
  near(slide.position, 130);
  near(bolt.position.y, height);
  near(bolt.rotation.y, 0);
  near(x('Tailstock') - start[0], -56.3);
  near(x('Quill') - start[2], -61.3);
});

test('tailstock clearance works in both directions and protects the mounted blank', () => {
  const model = new Machine(lathe);
  const slide = model.slides.tailstock;
  model.toggleClamp(slide, false);
  model.moveSlide(slide, 500);
  near(slide.position, 191.3);
  model.move('Z', 31.04);
  model.moveSlide(slide, 0);
  near(slide.position, 106.1);
  model.move('Q', 23);
  near(model.position.Q, 17.56);
  model.move('Q', 0);
  model.move('Z', -20);
  model.moveSlide(slide, 0);
  near(slide.position, 82);
  model.toggleClamp(slide, false);
  model.move('Q', 23);
  model.move('Z', 91);
  near(model.position.Q, 0);
  near(model.position.Z, 7);
  const stock = model.stock;
  model.load({ ...model.blank, length: 112 });
  assert.equal(model.stock, stock);
  assert.match(model.message, /tailstock/);
  model.sampleCut();
  assert.equal(model.running, false);
  assert.match(model.message, /tailstock/);
  model.reset();
  near(slide.offset, 0);
  assert.ok(slide.secured);
  sample(model);
});

test('unbolting stops a pass and both speeds stay off until the clamp has seated', () => {
  const model = new Machine(lathe);
  const slide = model.slides.tailstock;
  model.sampleCut();
  for (let i = 0; i < 100; i++) model.advance(1/60);
  const removed = model.stock.volume;
  assert.ok(removed > 0);
  model.toggleClamp(slide);
  assert.equal(model.running, false);
  assert.equal(model.sample, null);
  model.advance(1);
  model.sampleCut();
  assert.equal(model.running, false);
  for (const mode of ['slow', 'fast']) {
    model.setPower(model.drive, mode);
    assert.equal(model.drive.mode, 'off');
    assert.match(model.message, /tailstock/);
  }
  model.toggleClamp(slide);
  model.advance(.1);
  model.toggle();
  assert.equal(model.running, false);
  model.advance(1);
  model.toggle();
  assert.equal(model.running, true);
  near(model.stock.volume, removed);
  model.undo();
  near(model.stock.volume, 0);
});

test('an empty lathe can bring the tailstock closer than the loaded carriage permits', () => {
  const model = new Machine(lathe);
  const slide = model.slides.tailstock;
  model.load(null);
  model.move('Z', -26);
  model.toggleClamp(slide, false);
  model.moveSlide(slide, 0);
  near(slide.position, 49);
  const short = { ...model.blank, length: 48 };
  model.load(short);
  assert.equal(model.stock, null);
  model.moveSlide(slide, 53);
  model.load(short);
  near(model.position.Z, -22);
  near(model.stock.spec.length, 48);
});

test('the groover can part a bar, stop the lathe and undo separation', () => {
  const model = new Machine(lathe);
  model.changeTool(model.process.tools.find(t => t.shape === 'groove'));
  model.toggle();
  model.advance(.05);
  model.move('X', 0);
  model.advance(.05);
  assert.ok(model.stock.parted);
  assert.equal(model.running, false);
  assert.equal(model.stock.field.at(-1), 0);
  model.undo();
  assert.equal(model.stock.parted, false);
  near(model.stock.field.at(-1), model.blank.diameter / 2);
});

test('Unimat rocker changes winding on the same belt and coasts to a stop', () => {
  const model = new Machine(lathe);
  const { drive } = model;
  for (const [belt, slow, fast] of [
    ['BC·1', 130, 200], ['BC·2', 350, 560], ['AC·1', 920, 1500], ['AC·2', 2450, 4000],
  ]) {
    drive.setBelt(belt);
    assert.equal(drive.mode, 'off');
    model.setPower(drive, 'slow');
    model.advance(2);
    assert.equal(drive.rpm, slow);
    assert.equal(drive.mode, 'slow');
    drive.setBelt(belt === 'AC·1' ? 'AC·2' : 'AC·1');
    assert.equal(drive.belt.name, belt);
    model.setPower(drive, 'fast');
    model.advance(.1);
    assert.ok(drive.rpm > slow && drive.rpm < fast);
    model.advance(2);
    assert.equal(drive.rpm, fast);
    assert.equal(drive.mode, 'fast');
    model.setPower(drive, 'off');
    assert.equal(drive.mode, 'off');
    model.advance(.1);
    assert.ok(drive.rpm > 0 && drive.rpm < fast);
    model.advance(2);
    assert.equal(drive.rpm, 0);
    model.toggle();
    assert.equal(drive.mode, 'fast');
    model.stop();
  }
});

test('rocker depresses the marked end selected on the actual Unimat model', async () => {
  const model = new Machine(lathe);
  const rig = await bind(model);
  const { drive } = model;
  const rocker = rig.node('Rocker');
  for (const [z, expected] of [[-.009, 'slow'], [.009, 'fast'], [0, 'off']]) {
    const mode = drive.spec.power.contact({ z });
    assert.equal(mode, expected);
    model.setPower(drive, mode);
    rig.update();
    if (!z) near(rocker.rotation.x, 0);
    else {
      const end = rocker.position.clone().set(0, .0058, z).applyQuaternion(rocker.quaternion);
      assert.ok(end.y < .0058);
    }
  }
});

test('both speeds obey workholding and changes during a pass preserve undo', () => {
  const model = new Machine(lathe);
  model.setFixture(1);
  for (const mode of ['fast','slow']) {
    model.setPower(model.drive, mode);
    assert.equal(model.drive.mode, 'off');
    assert.match(model.message, /jaws/);
  }
  model.setFixture(0);
  model.sampleCut();
  for (let i = 0; i < 100; i++) model.advance(1/60);
  const removed = model.stock.volume;
  assert.ok(removed > 0);
  model.setPower(model.drive, 'fast');
  assert.ok(model.sample);
  for (let i = 0; i < 100; i++) model.advance(1/60);
  assert.ok(model.stock.volume > removed);
  model.setPower(model.drive, 'off');
  assert.equal(model.sample, null);
  assert.equal(model.stock.history.length, 1);
  model.undo();
  assert.equal(model.stock.volume, 0);
});

test('cabinet tools move between their own peg and the spindle axis, remaining pickable in both views', async () => {
  const model = new Machine(lathe), rig = await bind(model);
  const slide = model.slides.tailstock;
  const [centre, chuck] = slide.spec.socket.tools;
  const [az, el] = lathe.enclosure.camera.map(angle => angle * tau / 360);
  const eye = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  function pick(part, root) {
    const origin = part.localToWorld(new Vector3(0, 0, 16)).addScaledVector(eye, 2);
    const ray = new Raycaster(origin, eye.clone().negate());
    const hit = ray.intersectObject(root).find(({ object }) => {
      for (let p = object; p; p = p.parent) if (!p.visible) return false;
      return true;
    });
    const action = controlFor(hit.object, rig.targets);
    assert.equal(action?.kind, 'attachment');
    assert.equal(action.object, part);
    return action;
  }
  const board = rig.node('ToolBoard'), quill = rig.node('Quill');
  const base = rig.base.getWorldPosition(new Vector3());
  const root = rig.node(lathe.enclosure.root);
  const tool = rig.node(centre.name);
  const original = tool.position.clone();
  rig.showCabinet(true);
  assert.match(actionHint(pick(tool, root))[1], /fit/);
  model.toggleAttachment(slide, centre);
  model.move('Q', 6);
  rig.update();
  assert.equal(tool.parent, quill);
  assert.equal(rig.node(centre.name + ' peg').visible, true);
  const tip = bounds(rig.node('Centre point'));
  near((tip.min.x - base.x) * 1000, -81 + 186.3 - 46 - 6, .03);
  near((tip.getCenter(new Vector3()).y - base.y) * 1000, 87, .03);
  near((tip.getCenter(new Vector3()).z - base.z) * 1000, 30, .03);
  assert.match(actionHint(pick(tool, root))[1], /return/);
  assert.match(actionHint(pick(rig.node(chuck.name), root))[1], /swap/);
  model.toggleAttachment(slide, chuck);
  rig.update();
  assert.equal(tool.parent, board);
  near(tool.position.distanceTo(original), 0);
  assert.equal(rig.node(centre.name + ' peg').visible, false);
  assert.equal(rig.node(chuck.name).parent, quill);
  assert.equal(rig.node('Twist drill').visible, false);
  rig.showCabinet(false);
  const { component } = pick(rig.node(chuck.name), rig.base);
  model.toggleAttachment(component.slide, component.spec);
  rig.update();
  assert.equal(rig.node(chuck.name).parent, board);
  assert.equal(slide.tool, null);
});

test('live centre seats without cutting, follows Q and stops turning on withdrawal', async () => {
  const model = new Machine(lathe), rig = await bind(model);
  const slide = model.slides.tailstock, [centre, chuck] = slide.spec.socket.tools;
  model.toggleAttachment(slide, centre);
  model.toggleClamp(slide, false);
  near(model.slideLimits(slide)[0], 128);
  model.moveSlide(slide, 132);
  model.toggleClamp(slide, false);
  model.move('Q', 22);
  near(model.position.Q, 4);
  near(model.toolGap(slide), 0);
  model.toggle();
  model.advance(.15);
  rig.update();
  const angle = rig.node('Centre point').rotation.z;
  near(angle, model.drive.angle);
  assert.ok(angle > 0);
  near(model.stock.volume, 0);
  model.move('Q', 3);
  model.advance(.2);
  rig.update();
  near(rig.node('Centre point').rotation.z, angle);
  model.fitAttachment(slide, chuck, true);
  assert.equal(model.running, false);
  assert.equal(slide.tool, chuck);
  near(slide.position, 147);
  assert.match(model.message, /moved back/);
  const stock = model.stock;
  model.load({ ...model.blank, length: 112 });
  assert.equal(model.stock, stock);
  model.reset();
  assert.equal(slide.tool, null);
});

test('tailstock drilling needs spindle power, respects reach and saves the bore, chips and undo correctly', async () => {
  const model = new Machine(lathe), rig = await bind(model);
  const slide = model.slides.tailstock, [centre, chuck] = slide.spec.socket.tools;
  model.fitAttachment(slide, chuck, true);
  model.toggleClamp(slide, false);
  model.moveSlide(slide, 0);
  near(slide.position, 144);
  model.toggleClamp(slide, false);
  model.move('Q', 10);
  near(model.position.Q, 0);
  assert.match(model.message, /Start spindle/);
  model.toggle();
  model.advance(.2);
  model.move('Q', 8);
  model.advance(.05);
  rig.update();
  near(model.stock.bore.depth, 8);
  near(model.stock.volume, Math.PI * 1.5 ** 2 * (8 - .6));
  assert.ok(model.chips.count > 0);
  const volume = model.stock.volume;
  model.move('Q', 0);
  model.advance(.1);
  model.move('Q', 8);
  model.advance(.1);
  near(model.stock.volume, volume);
  const face = rig.node('Brass blank');
  const p = face.localToWorld(new Vector3(model.blank.length + 1, 0, 0));
  const bottom = new Raycaster(p, new Vector3(-1,0,0)).intersectObject(face)[0];
  near(bottom.distance * 1000, 9, .05);
  model.stop();
  model.move('Q', 15);
  near(model.position.Q, 8);
  model.move('Z', 91);
  near(model.position.Z, 36.5);
  model.move('Z', 20);
  model.toggle();
  model.advance(.1);
  model.move('Q', 23);
  model.advance(.1);
  near(model.stock.bore.depth, 16);
  let saved;
  globalThis.sessionStorage = { setItem: (_, v) => { saved = v; }, getItem: () => saved };
  try {
    saveSession('unimat-3', model);
    const restored = restoreSession('unimat-3', lathe);
    const slide = restored.slides.tailstock;
    assert.equal(slide.tool, chuck);
    assert.equal(slide.bit, chuck.bit);
    assert.equal(restored.running, false);
    near(restored.position.Q, 16);
    near(restored.stock.bore.depth, 16);
    restored.undo();
    near(restored.position.Q, 0);
    near(restored.stock.bore.depth, 8);
    near(restored.stock.volume, volume);
    restored.toggleAttachment(slide, centre);
    restored.move('Q', 23);
    near(restored.position.Q, 19.74);
    near(restored.toolGap(slide), .01);
  } finally { delete globalThis.sessionStorage; }
  model.undo();
  model.undo();
  rig.update();
  near(model.stock.volume, 0);
  assert.equal(model.stock.bore, undefined);
  assert.equal(model.chips.count, 0);
});

test('quill respects a thin turned tip and the released slide can withdraw without jumping', () => {
  const model = new Machine(lathe);
  const slide = model.slides.tailstock;
  model.stock.field[model.stock.nx] = 1;
  model.fitAttachment(slide, slide.spec.socket.tools[1], true);
  model.toggleClamp(slide, false);
  model.moveSlide(slide, 144);
  model.toggleClamp(slide, false);
  model.toggle();
  model.advance(.1);
  model.move('Q', 9);
  model.advance(.1);
  near(model.position.Q, .6);
  near(model.stock.innerRadius(model.blank.length), 1);
  model.toggleClamp(slide, false);
  model.moveSlide(slide, 144.1);
  near(slide.position, 144.1);
  model.moveSlide(slide, 120);
  near(slide.position, 144.1);
  model.moveSlide(slide, 149);
  near(slide.position, 149);
});

test('fitting at close quarters preserves work, leadscrews and clamp state or declines an impossible swap', () => {
  const model = new Machine(lathe);
  const slide = model.slides.tailstock;
  const [centre, chuck] = slide.spec.socket.tools;
  model.move('Z', 41.72);
  model.toggleClamp(slide, false);
  model.moveSlide(slide, 121.7);
  model.toggleClamp(slide, false);
  model.toggle();
  const original = model.position;
  const stock = model.stock;
  model.toggleAttachment(slide, centre);
  near(slide.position, 130.3);
  assert.equal(model.running, false);
  model.advance(.5);
  assert.ok(slide.secured);
  model.toggleAttachment(slide, chuck);
  near(slide.position, 141.3);
  assert.deepEqual(model.position, original);
  assert.equal(model.stock, stock);
  model.toggleClamp(slide, false);
  model.fitAttachment(slide, chuck, true);
  near(slide.position, 144);
  assert.ok(slide.released);
  model.reset();
  model.load({ ...model.blank, length: 112 });
  model.move('Z', 50);
  model.move('Q', 23);
  model.toggleAttachment(slide, centre);
  model.fitAttachment(slide, chuck, true);
  assert.equal(slide.tool, centre);
  assert.equal(slide.bit, null);
  assert.match(model.message, /Retract Q/);
});

test('all 14 rack tools are independently pickable, move onto the right mount and return', async () => {
  const model = new Machine(lathe), rig = await bind(model);
  const slide = model.slides.tailstock, chuck = slide.spec.socket.tools[1];
  const cutters = model.process.tools.slice(1);
  assert.equal(cutters.length, 6);
  assert.equal(chuck.bits.length, 8);
  rig.showCabinet(true);
  rig.update();
  const base = rig.base.getWorldPosition(new Vector3());
  const rack = rig.node('ToolBoard');
  for (const [az, el] of [lathe.enclosure.camera, lathe.toolRack.camera]) {
    const a = az * tau/360, b = el * tau/360;
    const eye = new Vector3(Math.sin(a)*Math.cos(b), Math.sin(b), Math.cos(a)*Math.cos(b));
    for (const spec of [...cutters, ...chuck.bits]) {
      const part = rig.node(spec.name);
      const mid = spec.diameter ? new Vector3(0, spec.length/2, 0) : new Vector3(0, 0, 6);
      const ray = new Raycaster(part.localToWorld(mid).addScaledVector(eye, 2), eye.clone().negate());
      ray.layers.enable(1);
      const hit = ray.intersectObject(rig.node('Stand')).find(({ object }) => {
        for (let p = object; p; p = p.parent) if (!p.visible) return false;
        return true;
      });
      const action = controlFor(hit.object, rig.targets);
      assert.equal(action?.component.spec, spec, spec.name);
      assert.match(actionHint(action)[1], spec.diameter ? /chuck/ : /cross slide/);
    }
  }
  for (const bit of chuck.bits) {
    const part = rig.node(bit.name);
    const start = part.getWorldPosition(new Vector3());
    model.selectBit(slide, bit);
    rig.update();
    assert.equal(slide.tool, chuck);
    assert.equal(part.parent.name, 'Twist drill');
    assert.equal(rack.getObjectByName(bit.name), undefined);
    const tip = part.localToWorld(new Vector3(0, bit.length, 0)).sub(base).multiplyScalar(1000);
    near(tip.x, -81 + slide.position - chuck.length - bit.length, .02);
    near(tip.y, 87, .02);
    near(tip.z, 30, .02);
    assert.match(actionHint(rig.targets.get(part))[1], /return/);
    model.selectBit(slide, bit);
    rig.update();
    assert.equal(slide.bit, null);
    assert.equal(slide.tool, chuck);
    near(part.getWorldPosition(new Vector3()).distanceTo(start), 0);
  }
  for (const tool of cutters) {
    const part = rig.node(tool.name);
    model.selectCutter(tool);
    rig.update();
    assert.equal(part.parent, rig.node('Tooling'));
    assert.equal(rack.getObjectByName(tool.name), undefined);
    const tip = part.getWorldPosition(new Vector3()).sub(base).multiplyScalar(1000);
    near(tip.x, -81 + 46 + model.position.Z, .02);
    near(tip.y, 87, .02);
    near(tip.z, 30 + model.position.X, .02);
    model.selectCutter(tool);
    rig.update();
    assert.equal(model.tool, model.process.tools[0]);
    assert.equal(rack.getObjectByName(tool.name), part);
  }
});

test('identical radial plunges leave six distinct geometries matching the edge dimensions', () => {
  const profiles = new Set();
  for (const tool of lathe.process.tools.slice(1)) {
    const model = new Machine(lathe);
    model.selectCutter(tool);
    model.move('Z', 0);
    model.toggle();
    model.advance(.05);
    model.move('X', 7);
    model.advance(.1);
    const radius = offset => model.stock.field[Math.round((46 + offset) / model.stock.dx)];
    profiles.add(Array.from({length: 36}, (_, i) => radius(i/10)).join(','));
    near(radius(tool.radius + .1), 11);
    near(radius(0), tool.shape === 'bead' ? 10 : 7);
    if (tool.shape === 'groove') near(radius(tool.radius), 7);
    if (tool.shape === 'round') near(radius(1), 9 - Math.sqrt(3));
    if (tool.shape === 'turn') near(radius(1), 7 + (tool.name.startsWith('60') ? Math.sqrt(3) : 1));
    if (tool.shape === 'bead') near(radius(3), 7);
    model.undo();
    near(radius(0), 11);
  }
  assert.equal(profiles.size, 6);
});

test('pilot drilling, widening and deepening preserve the stepped bore, volume, undo and session', async () => {
  const model = new Machine(lathe), rig = await bind(model);
  const slide = model.slides.tailstock, chuck = slide.spec.socket.tools[1];
  const pilot = chuck.bits.find(b => b.diameter === 2), wide = chuck.bits.at(-1);
  function drill(bit, depth) {
    model.move('Q', 0);
    model.selectBit(slide, bit);
    model.toggleClamp(slide, false);
    model.moveSlide(slide, 0);
    model.toggleClamp(slide, false);
    model.toggle();
    model.advance(.1);
    model.move('Q', depth);
    model.advance(.1);
    model.stop();
    rig.update();
  }
  drill(pilot, 8);
  const volume = model.stock.volume;
  near(volume, Math.PI * (8 - .4));
  drill(wide, 4);
  const stock = model.stock;
  near(stock.innerRadius(82), 2.5);
  near(stock.innerRadius(77), 1);
  near(stock.innerRadius(73), 0);
  near(stock.clearDepth(pilot), 8);
  near(stock.clearDepth(wide), 4);
  near(stock.volume, volume + Math.PI * (2.5 ** 2 * (4 - 1) - (4 - .4)));
  const face = rig.node('Brass blank');
  const depthAt = r => {
    const from = face.localToWorld(new Vector3(83, r, 0));
    return new Raycaster(from, new Vector3(-1,0,0)).intersectObject(face)[0].distance*1000 - 1;
  };
  near(depthAt(.5), 7.7, .02);
  near(depthAt(2), 2.8, .02);
  const afterWiden = stock.volume;
  model.selectCutter(model.process.tools.at(-1));
  let saved;
  globalThis.sessionStorage = { setItem: (_, v) => { saved = v; }, getItem: () => saved };
  try {
    saveSession('unimat-3', model);
    const savedModel = restoreSession('unimat-3', lathe);
    assert.equal(savedModel.tool, model.tool);
    assert.equal(savedModel.slides.tailstock.bit, wide);
    assert.deepEqual(savedModel.stock.boreProfile(), stock.boreProfile());
    near(savedModel.stock.volume, afterWiden);
    savedModel.undo();
    near(savedModel.stock.volume, volume);
    near(savedModel.stock.innerRadius(82), 1);
  } finally { delete globalThis.sessionStorage; }
  drill(pilot, 7);
  near(stock.volume, afterWiden);
  drill(wide, 9);
  near(stock.innerRadius(77), 2.5);
  near(stock.volume, Math.PI * 2.5 ** 2 * 8);
  assert.equal(stock.steps.length, 1);
  model.undo();
  near(stock.volume, afterWiden);
});

test('shallow spotting followed by a narrower drill never creates an inverted step', () => {
  const { stock, slides } = new Machine(lathe);
  const bits = slides.tailstock.spec.socket.tools[1].bits;
  stock.drill(.3, bits.at(-1));
  near(stock.innerRadius(82), .5);
  stock.drill(3, bits[1]);
  near(stock.innerRadius(82), 1);
  near(stock.volume, Math.PI * (3 - .4));
  assert.equal(stock.steps.length, 1);
});

test('Unimat indicator follows a live cut and retains its zero through lift, traverse and undo', () => {
  assert.equal(new Machine(mill).gauge, undefined);
  const model = new Machine(lathe), { gauge, stock } = model;
  gauge.deploy(stock);
  near(gauge.station, 41);
  near(gauge.measure(stock).stroke, 5);
  near(gauge.measure(stock).diameter, 22);
  sample(model);
  const cut = gauge.measure(stock);
  near(cut.diameter, 18.48);
  near(cut.stroke, 3.24);
  near(cut.delta, -1.76);
  gauge.zero(stock);
  gauge.toggleProbe(stock);
  assert.equal(gauge.measure(stock).diameter, null);
  assert.equal(gauge.measure(stock).delta, null);
  gauge.zero(stock);
  gauge.toggleProbe(stock);
  near(gauge.measure(stock).delta, 0);
  gauge.lift();
  gauge.move(stock, 24);
  gauge.touch(stock);
  near(gauge.measure(stock).delta, 1.76);
  gauge.move(stock, 60, 0);
  model.undo();
  assert.equal(gauge.measure(stock).limit, true);
  near(gauge.height, 1);
  near(gauge.measure(stock).stroke, 10);
  assert.equal(gauge.measure(stock).diameter, null);
  gauge.touch(stock);
  near(gauge.measure(stock).diameter, 22);
});

test('spherical tip bridges narrow slots, follows a taper and clears parted material', () => {
  const model = new Machine(lathe), { gauge, stock } = model;
  gauge.deploy(stock);
  const centre = Math.round(gauge.station / stock.dx), r = gauge.spec.tip;
  stock.field.fill(8, centre-9, centre+10);
  near(gauge.measure(stock).surface, 11 + Math.sqrt(r*r - 1) - r);
  stock.field.fill(8, centre-30, centre+31);
  near(gauge.measure(stock).surface, 8);
  for (let i = -30; i <= 30; i++) stock.field[centre+i] = 8 + i*stock.dx*.5;
  near(gauge.measure(stock).surface, 8 + r*(Math.hypot(1,.5) - 1));
  stock.field.fill(0, centre-30);
  stock.parted = true;
  assert.equal(gauge.measure(stock).surface, null);
  gauge.move(stock, -100);
  near(gauge.station, 15);
  near(gauge.measure(stock).diameter, 22);
  model.load(null);
  assert.equal(gauge.active, false);
  gauge.deploy(null);
  assert.equal(gauge.measure(null).contact, false);
  model.load(model.blank);
  assert.equal(gauge.active, false);
});

test('Unimat defaults to its cabinet and remembers a bare lathe and door settings in this tab', () => {
  const model = new Machine(lathe);
  assert.equal(model.cabinet, true);
  assert.equal(new Machine(mill).cabinet, false);
  model.panels.Left.set(.35);
  model.cabinet = false;
  let saved;
  globalThis.sessionStorage = { setItem: (_, v) => { saved = v; }, getItem: () => saved };
  try {
    saveSession('unimat-3', model);
    const copy = restoreSession('unimat-3', lathe);
    assert.equal(copy.cabinet, false);
    near(copy.panels.Left.value, .35);
    const old = JSON.parse(saved).snapshot;
    delete old.cabinet;
    saved = JSON.stringify(old);
    assert.equal(restoreSession('unimat-3', lathe).cabinet, true);
  } finally { delete globalThis.sessionStorage; }
});

test('indicator pose and working height survive a page reload with the probe lifted', () => {
  const model = new Machine(lathe), { stock, gauge } = model;
  gauge.deploy(stock);
  gauge.move(stock, 28, 7.5);
  gauge.setCollar(166);
  gauge.zero(stock);
  sample(model);
  gauge.lift();
  gauge.move(stock, 63);
  let saved;
  globalThis.sessionStorage = { setItem: (_, v) => { saved = v; }, getItem: () => saved };
  try {
    saveSession('unimat-3', model);
    const copy = restoreSession('unimat-3', lathe);
    assert.equal(copy.gauge.active, true);
    near(copy.gauge.station, 63);
    near(copy.gauge.collar, 166);
    assert.equal(copy.gauge.measure(copy.stock).contact, false);
    copy.gauge.touch(copy.stock);
    near(copy.gauge.height, 7.5);
    near(copy.gauge.measure(copy.stock).delta, -1.76);
  } finally { delete globalThis.sessionStorage; }
});

test('stand links stay joined and the modelled plunger and both hands follow contact', async () => {
  const model = new Machine(lathe), { gauge, stock } = model;
  const rig = await bind(model);
  const part = name => rig.node('Indicator ' + name);
  assert.equal(part('stand').visible, true);
  const action = controlFor(part('hand'), rig.targets);
  assert.match(actionHint(action, 'Cabinet')[1], /measure/);
  assert.match(actionHint(action, 'Gauge')[1], /zero/);
  for (const [mesh, kind] of [['plunger','probe'], ['upper arm','arm'], ['collar','collar']]) {
    assert.equal(controlFor(part(mesh), rig.targets).kind, kind);
  }
  rig.showCabinet(false);
  rig.update();
  assert.equal(part('stand').visible, false);
  gauge.deploy(stock);
  rig.update();
  assert.equal(part('stand').visible, true);
  const base = rig.base.getWorldPosition(new Vector3());
  const tipY = () => (bounds(part('plunger')).min.y - base.y) * 1000;
  const zero = part('hand').rotation.z;
  near(tipY(), 98, .02);
  sample(model);
  rig.update();
  near(tipY(), 96.24, .02);
  near((part('hand').rotation.z - zero) / tau, 1.76);
  near(part('turns').rotation.z / tau, -.324);
  gauge.zero(stock);
  rig.update();
  near(part('hand').rotation.z, zero);
  const checkLink = (name, start, end, length) => {
    const link = part(name);
    const tip = new Vector3(0, length, 0).applyQuaternion(link.quaternion).add(link.position);
    near(link.position.distanceTo(part(start).position), 0);
    near(tip.distanceTo(part(end).position), 0);
  };
  for (const station of gauge.limits(stock)) for (const y of gauge.spec.collarLimits) {
    gauge.setCollar(y);
    gauge.move(stock, station, 6);
    rig.update();
    near(rig.node('StandIndicator').position.x * 1000, gauge.spec.origin[0] + station);
    checkLink('lower arm', 'collar', 'elbow', gauge.spec.links[0]);
    checkLink('upper arm', 'elbow', 'wrist', gauge.spec.links[1]);
  }
  rig.showCabinet(true, { rack: true });
  rig.update();
  assert.equal(part('stand').visible, false);
});

function reloadStock(model) {
  let saved;
  globalThis.sessionStorage = { setItem: (_, v) => { saved = v; }, getItem: () => saved };
  try {
    saveSession('test', model);
    return restoreSession('test', model.spec);
  } finally { delete globalThis.sessionStorage; }
}

for (const spec of [lathe, mill]) {
  test(spec.asset + ' · flip, reset stock and undo preserve setup and restore both sides', () => {
    const model = new Machine(spec);
    model.load({ ...model.blank, material: 'Copper' });
    model.changeTool(model.process.tools[1]);
    model.setCnc(true);
    sample(model);
    const field = model.stock.field.slice(), v = model.stock.volume;
    model.toggle();
    if (model.cnc) model.command('X', 18);
    model.flipStock();
    assert.equal(model.stock.flipped, true);
    assert.equal(model.running || model.feeding, false);
    assert.equal(model.secured, false);
    model.advance(1);
    assert.equal(model.secured, true);
    near(model.stock.volume, v);
    const reloaded = reloadStock(model);
    assert.equal(reloaded.stock.flipped, true);
    reloaded.undo();
    assert.deepEqual(reloaded.stock.field, field);
    assert.equal(reloaded.stock.flipped, false);
    model.resetStock();
    model.advance(1);
    assert.equal(model.stock.flipped, false);
    assert.equal(model.stock.volume, 0);
    assert.equal(model.chips.count, 0);
    assert.equal(model.tool, model.process.tools[1]);
    assert.equal(model.stock.spec.material, 'Copper');
    assert.equal(model.cnc, spec === mill);
    assert.ok(model.stock.field.every(h => h === (spec === mill ? 14 : 11)));
    const fresh = reloadStock(model);
    fresh.undo();
    assert.equal(fresh.stock.flipped, true);
    near(fresh.stock.volume, v);
    fresh.flipStock();
    assert.deepEqual(fresh.stock.field, field);
    fresh.load(null);
    fresh.flipStock();
    fresh.resetStock();
    assert.equal(fresh.stock, null);
  });
}

test('turning over a block mirrors an off-centre pocket and the opposing cutter breaks through only once', async () => {
  const model = withCutter(mill), { stock } = model, rig = await bind(model);
  const at = (x,z) => [Math.round((x+42)/stock.dx), Math.round((z+26)/stock.dz)];
  const i = (x,z) => z*(stock.nx+1) + x;
  const slot = { x: 5, y: 9, z: 8 };
  stock.cut(slot, model.tool);
  const first = stock.volume;
  const original = stock.field.slice();
  model.flipStock();
  model.advance(1);
  rig.update();
  near(stock.bottom(...at(5,-8)), 5);
  near(stock.bottom(...at(5,8)), 0);
  near(stock.field[i(...at(5,-8))], 14);
  const mesh = rig.node('Brass blank');
  function distance(x,y,z,dir) {
    const ray = new Raycaster(mesh.localToWorld(new Vector3(x,y,z)), new Vector3(0,dir,0));
    return ray.intersectObject(mesh)[0]?.distance * 1000;
  }
  near(distance(5,-1,-8,1), 6);
  near(distance(5,15,-8,-1), 1);
  stock.cut({ x: 5, y: 2, z: -8 }, model.tool);
  near(stock.volume, first * 14/5);
  near(stock.field[i(...at(5,-8))], 5);
  rig.update();
  assert.ok(Number.isNaN(distance(5,15,-8,-1)));
  const copy = reloadStock(model);
  near(copy.stock.bottom(...at(5,-8)), 5);
  copy.flipStock();
  near(copy.stock.bottom(...at(5,8)), 9);
  near(copy.stock.field[i(...at(5,8))], 9);
  assert.equal(copy.stock.cut({ x:5, y:0, z:8 }, model.tool), undefined);
  model.undo();
  rig.update();
  near(distance(5,-1,-8,1), 6);
  model.undo();
  rig.update();
  assert.deepEqual(stock.field, original);
  near(distance(5,15,8,-1), 6);
});

test('reversing a turned bar changes jaw grip and carries a stepped bore to the chuck', async () => {
  const model = new Machine(lathe), { stock } = model, rig = await bind(model);
  const bits = model.slides.tailstock.spec.socket.tools[1].bits;
  const end = { x: 82, y: 7, z: 0 };
  stock.cut(end, model.tool);
  stock.cut({ ...end, x: 65 }, model.tool);
  stock.drill(11, bits[1]);
  stock.drill(5, bits.at(-1));
  const before = stock.field.slice(), volume = stock.volume;
  model.flipStock();
  model.advance(1);
  rig.update();
  near(stock.volume, volume);
  assert.deepEqual(stock.field, before.slice().reverse());
  for (const name of lathe.fixture.jaws) near(rig.node(name).position.length(), .007);
  near(stock.innerRadius(0), 2.5);
  near(stock.innerRadius(9), 1);
  near(stock.innerRadius(82), 0);
  near(stock.clearDepth(bits[1]), 0);
  stock.drill(7, bits[3]);
  rig.update();
  const mesh = rig.node('Brass blank');
  const depth = (start,dir) => {
    const ray = new Raycaster(mesh.localToWorld(new Vector3(start,0,0)), new Vector3(dir,0,0));
    return ray.intersectObject(mesh)[0].distance * 1000 - 1;
  };
  near(depth(-1,1), 11, .01);
  near(depth(83,-1), 7, .01);
  const copy = reloadStock(model);
  copy.flipStock();
  near(copy.stock.innerRadius(0), 1.5);
  near(copy.stock.clearDepth(bits[1]), 11);
  near(copy.stock.innerRadius(82), 2.5);
  assert.deepEqual(copy.stock.field, before);
  model.undo();
  near(stock.volume, volume);
  near(stock.innerRadius(82), 0);
  model.undo();
  near(stock.innerRadius(82), 2.5);
});

test('reversing a parted bar only remounts the retained length and can be machined again', () => {
  const model = new Machine(lathe), { stock } = model;
  const blade = model.process.tools[3];
  stock.cut({x: 49, y: 7, z:0}, model.tool);
  stock.endPass();
  stock.cut({x: 52, y: 0, z:0}, blade);
  assert.ok(stock.parted);
  const original = stock.field.slice();
  near(stock.length, 51.4);
  model.flipStock();
  model.advance(1);
  near(model.workpiece.length, 51.4);
  near(stock.field[24], 7);
  near(stock.field[stock.end], 11);
  near(stock.field[stock.end + 1], 0);
  assert.equal(stock.parted, false);
  model.gauge.deploy(stock);
  near(model.gauge.limits(stock)[1], 49.3);
  const removed = stock.volume;
  sample(model);
  assert.ok(stock.volume > removed);
  model.undo();
  model.undo();
  assert.equal(stock.parted, true);
  assert.deepEqual(stock.field, original);
  model.resetStock();
  near(stock.length, 82);
  assert.equal(stock.parted, false);
});

test('opposing drill points intersect without counting an overlapping bore twice', () => {
  const model = new Machine(lathe), { stock } = model;
  const bit = model.slides.tailstock.spec.socket.tools[1].bits.at(-1);
  stock.cut({ x: 32.6, y: 0, z: 0 }, model.process.tools[3]);
  near(stock.length, 32);
  model.flipStock();
  const v = stock.volume;
  stock.drill(18, bit);
  model.flipStock();
  stock.drill(18, bit);
  near(stock.volume - v, 32 * Math.PI * bit.radius ** 2);
  for (const [,radius] of stock.boreWall()) near(radius, bit.radius);
  stock.endPass();
  assert.equal(stock.drill(20, bit), undefined);
});

test('flipping a milled block brushes off the workface and leaves table chips in place', () => {
  const model = withCutter(mill);
  sample(model);
  const { chips } = model;
  const table = chips.particles.filter(p => p.support === 1);
  assert.ok(table.length);
  assert.ok(chips.particles.some(p => p.support === 0));
  model.flipStock();
  assert.ok(chips.particles.every(p => p.support !== 0));
  assert.deepEqual(chips.particles.filter(p => p.support === 1), table);
});

function partBar(model, position = 0) {
  model.changeTool(model.process.tools.find(t => t.name === '1 mm parting blade'));
  model.move('Z', position);
  model.toggle();
  model.advance(.4);
  model.move('X', 0);
  model.advance(1/60);
  assert.equal(model.running, false);
  return model.parts.items.at(-1);
}

async function settleParts(model) {
  await model.parts.ready;
  assert.ok(model.parts.R);
  for (let i = 0; i < 900 && model.busy; i++) model.advance(1/60);
  assert.equal(model.busy, false);
}

test('parting retains the turned and drilled end, counts only kerf chips and releases it with spin', async () => {
  const model = new Machine(lathe), { stock } = model;
  sample(model);
  const bit = model.slides.tailstock.spec.socket.tools[1].bits[3];
  stock.drill(10, bit);
  stock.endPass();
  const volume = stock.volume, before = stock.field.slice();
  const part = partBar(model,-12);
  assert.equal(model.parts.items.length, 1);
  near(stock.length, 33.4);
  near(part.stock.length, 47.4);
  near(stock.volume - volume, 1.1*Math.PI*11*11);
  assert.deepEqual(part.stock.field, before.slice(346));
  near(part.stock.innerRadius(part.stock.length - 4), bit.radius);
  near(part.stock.innerRadius(0), 0);
  assert.equal(stock.bore, undefined);
  near(part.position[0], -81+34.6);
  near(part.position[1], 87);
  assert.ok(part.spin.x < 0);
  await model.parts.ready;
  model.advance(1/60);
  assert.ok(part.position[1] < 87 && part.velocity[1] < 0);
  await settleParts(model);
  assert.ok(part.position[1] < 86 && part.position[1] > -1);
  const restored = reloadStock(model);
  assert.equal(restored.parts.items.length, 1);
  const piece = restored.parts.items[0];
  assert.deepEqual(piece.position, part.position);
  assert.deepEqual(piece.stock.field, part.stock.field);
  near(piece.stock.innerRadius(piece.stock.length - 4), bit.radius);
  restored.undo();
  assert.equal(restored.parts.items.length, 0);
  assert.deepEqual(restored.stock.field, before);
  near(restored.stock.volume, volume);
  near(restored.stock.bore.depth, 10);
  model.undo();
  assert.equal(model.parts.items.length, 0);
});

test('a cut through a bore opens both faces, and the fallen mesh stays selectable independently', async () => {
  const model = new Machine(lathe), rig = await bind(model);
  const { stock } = model;
  const bit = model.slides.tailstock.spec.socket.tools[1].bits.at(-1);
  stock.drill(21,bit);
  stock.endPass();
  const part = partBar(model, 23);
  near(part.stock.length, 12.4);
  near(part.stock.innerRadius(0), 2.5);
  near(stock.innerRadius(stock.length), 2.5);
  near(stock.bore.depth, 7.4);
  await settleParts(model);
  rig.update();
  const mesh = rig.node('Part ' + part.id);
  const hit = controlFor(mesh, rig.targets);
  assert.equal(hit.component, part);
  assert.match(actionHint(hit)[1], /inspect or delete/);
  assert.equal(mesh.parent.parent, rig.base);
  const world = mesh.getWorldPosition(new Vector3());
  model.drive.angle += 2;
  rig.showCabinet(true);
  rig.update();
  near(world.distanceTo(mesh.getWorldPosition(new Vector3())), 0);
  const retained = stock.field.slice();
  model.parts.remove(part);
  rig.update();
  assert.equal(mesh.parent, null);
  assert.equal(rig.targets.has(mesh), false);
  assert.deepEqual(stock.field, retained);
  assert.equal(reloadStock(model).parts.items.length, 0);
});

test('inspection returns to the current offcut pose after orbit, pan and zoom', async () => {
  const model = new Machine(lathe), part = partBar(model, -12);
  const rig = await bind(model), source = rig.partMesh(part), pivot = new Group();
  const centre = source.geometry.boundingSphere.center;
  const workshop = new OrthographicCamera(-.3, .3, .2, -.2, .001, 12);
  workshop.position.set(.8, .6, 1.2);
  workshop.lookAt(.02, .06, -.1);
  workshop.zoom = 1.7;
  workshop.updateProjectionMatrix();
  workshop.updateMatrixWorld();
  const eye = new OrthographicCamera(-60, 60, 40, -40, .01, 4000);
  function checkLanding(target = new Vector3()) {
    eye.lookAt(target);
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld();
    liftPart(pivot, source, workshop, eye, 0, target);
    for (const offset of [new Vector3(), new Vector3(10, 4, 2), new Vector3(-3, 7, -4)]) {
      const original = source.localToWorld(centre.clone().add(offset)).project(workshop);
      const lifted = pivot.localToWorld(offset).project(eye);
      near(lifted.x, original.x);
      near(lifted.y, original.y);
    }
  }
  eye.position.set(200, 30, 600);
  checkLanding();
  const initial = source.matrixWorld.clone();
  liftPart(pivot, source, workshop, eye, 1);
  near(pivot.position.length(), 0);
  near(pivot.scale.x, 1);
  near(pivot.quaternion.w, 1);
  assert.ok(source.matrixWorld.equals(initial));
  await settleParts(model);
  rig.update();
  assert.ok(!source.matrixWorld.equals(initial));
  eye.position.set(-150, 480, 60);
  eye.zoom = 3;
  checkLanding(new Vector3(20, -6, 3));
});

test('successive offcuts settle, can be deleted separately, and undo only removes the matching part', async () => {
  const model = new Machine(lathe);
  const first = partBar(model, 22);
  await settleParts(model);
  model.retract();
  const second = partBar(model, 0);
  assert.notEqual(first.id, second.id);
  await settleParts(model);
  assert.equal(model.parts.items.length, 2);
  model.undo();
  assert.deepEqual(model.parts.items, [first]);
  model.parts.remove(first);
  assert.equal(model.parts.items.length, 0);
  assert.equal(model.busy, false);
});

test('a closed through-cut releases a mill island while a pocket and the clamped rim stay held', async () => {
  for (const cnc of [false, true]) {
    const model = withCutter(mill);
    model.setCnc(cnc);
    const { stock } = model;
    const path = [['X',14], ['Y',-10], ['X',-14], ['Y',10]];
    const feed = (axis,n) => { model.move(axis,n); model.advance(.05); };
    model.move('X',-14);
    model.move('Y',10);
    model.toggle();
    model.advance(.05);
    feed('Z',-92);
    for (const [axis,value] of path) feed(axis,value);
    assert.equal(model.parts.items.length, 0);
    feed('Z', -95);
    for (const [axis,value] of path) feed(axis,value);
    assert.equal(model.running, false);
    assert.equal(model.parts.items.length, 1);
    const [part] = model.parts.items;
    near(part.stock.field[(part.stock.field.length-1)/2],14);
    near(stock.field[(stock.field.length-1)/2],0);
    near(stock.field[0],14);
    await settleParts(model);
    near(part.position[1],77.7,.12);
    const copy = reloadStock(model);
    assert.deepEqual(copy.parts.items[0].stock.field, part.stock.field);
    model.undo();
    assert.equal(model.parts.items.length, 0);
    assert.ok(stock.field.every(h => h === 14));
  }
});

test('Sherline · six pickable end mills swap between the drilled block and the collet', async () => {
  const model=new Machine(mill), rig=await bind(model);
  const block=rig.node('End mill block');
  const sockets=block.children.filter(p=>p.name.endsWith(' socket'));
  assert.equal(sockets.length,6);
  const sizes = new Set();
  for(const slot of sockets) {
    const {spec}=rig.targets.get(slot).component;
    sizes.add(spec.radius);
    const part=rig.node(spec.name);
    assert.equal(part.parent,slot);
    model.toggle();
    model.selectCutter(spec);
    rig.update();
    assert.equal(model.running,false);
    assert.equal(part.parent,rig.node('Tooling'));
    assert.equal(model.tool,spec);
    model.selectCutter(spec);rig.update();
    assert.equal(part.parent,slot);
    assert.equal(model.tool,null);
  }
  assert.equal(sizes.size,6);
});

test('Unimat · swivelling rotates both holder and cutting profile about the screw and preserves cuts', async () => {
  const model=new Machine(lathe), rig=await bind(model);
  const post=model.slides.post, tool=rig.node('Turning tool');
  const pivot=rig.node('Tool post bolt');
  const initial=pivot.getWorldPosition(new Vector3());
  model.moveSlide(post,25);
  near(post.position,0);
  model.toggleClamp(post,false);
  model.moveSlide(post,25);
  model.toggle();
  assert.equal(model.running,false);
  rig.update();
  const turned=pivot.getWorldPosition(new Vector3());
  near(turned.x,initial.x);
  const tip=tool.getWorldPosition(new Vector3()).sub(rig.base.getWorldPosition(new Vector3())).multiplyScalar(1000);
  const [dx,dr]=model.edge.lead;
  near(tip.x,-81+46+model.position.Z+dx,.02);
  near(tip.z,30+model.position.X+dr,.02);
  assert.ok(dx < -10 && dr > 3);
  model.toggleClamp(post,false);
  model.move('X',0);
  near(model.position.X+dr,11,.025);
  model.toggle();model.advance(.3);
  model.move('X',model.position.X-1.5);model.advance(.1);
  const {stock}=model;
  const minimum = stock.field.indexOf(Math.min(...stock.field))*stock.dx;
  near(minimum,46+model.position.Z+dx,stock.dx*2);
  const volume=stock.volume;
  assert.ok(volume>0);
  model.toggleClamp(post,false);
  model.moveSlide(post,-60);
  near(post.position,-30);
  near(stock.volume,volume);
  model.reset();
  near(post.position,0);
  assert.ok(post.secured);
});

test('Sherline · empty collet cannot cut or block on a missing bit, including after reload and reset', async () => {
  const model = new Machine(mill);
  const rig = await bind(model);
  const tools = rig.node('Tooling');
  assert.equal(model.tool, null);
  assert.deepEqual(tools.children.map(o => o.name), ['Collet']);
  model.sampleCut();
  assert.ok(!model.running && !model.sample);
  model.move('Z', -85);
  near(model.position.Z, -85, .03);
  model.toggle();
  model.advance(.2);
  assert.ok(model.running && !model.canCut);
  model.move('X', 4);
  model.advance(.2);
  assert.equal(model.stock.volume, 0);
  assert.equal(reloadStock(model).tool, null);
  model.changeTool(mill.process.tools[0]);
  rig.update();
  assert.equal(tools.children.length, 2);
  assert.equal(reloadStock(model).tool, mill.process.tools[0]);
  sample(model);
  const cut = model.stock.volume;
  model.reset();
  rig.update();
  assert.equal(model.tool, null);
  assert.equal(tools.children.length, 1);
  near(model.stock.volume, cut);
});

test('Smiley stays seated on a 90.8 mm blank, lifts by its rim and falls onto the bench', async () => {
  const m = new Machine(mill);
  m.setCnc(true);
  m.load({ ...m.blank, length:90.8, material:'Copper' });
  m.changeTool(m.process.tools.find(tool => tool.radius === 1));
  m.playback = 20;
  m.runProgram();
  for (let i = 0; i < 1200 && m.job; i++) m.advance(.021);
  const { parts } = m, [part] = parts.items;
  const start = part.position.slice();
  await parts.ready;
  for (let i=0; i<65; i++) {
    m.advance(1/60);
    assert.ok(Math.hypot(...part.position.map((x,i) => x-start[i])) < .2);
  }

  const rig = await bind(m);
  // Grab a sleeping body, at the actual local offset under the pointer.
  const local = new Vector3(17,14,0);
  const point = rig.partMesh(part).localToWorld(local.clone());
  const target = rig.partMesh(part).parent.worldToLocal(point).toArray();
  assert.ok(parts.grab(part,local.toArray(),target,22));
  assert.equal(parts.grab(part,local.toArray(),target),false);
  parts.moveGrip([target[0],149,target[2]]);
  for (let i=0; i<24; i++) m.advance(1/60);
  assert.ok(part.position[1] > 100 && Math.abs(part.rotation.z) > .25);
  parts.moveGrip([220,149,130]);
  for (let i=0; i<60; i++) m.advance(1/60);
  rig.update();
  const handle = rig.partMesh(part).localToWorld(local.clone());
  near(rig.partMesh(part).parent.worldToLocal(handle).distanceTo(new Vector3(220,149,130)),0,2);
  const y = part.position[1];
  parts.drop();
  m.advance(1/60);
  assert.ok(part.position[1] < y && part.velocity[1] < 0);
  await settleParts(m);
  assert.ok(part.position[0] > 165 && part.position[2] > 80);
  near(part.position[1],0,.15);
  const saved = reloadStock(m).parts.items[0];
  assert.deepEqual(saved.position,part.position);
  assert.deepEqual(saved.rotation,part.rotation);
  m.undo();
  assert.equal(parts.items.length,0);
});

test('a lathe offcut can be picked up again and undo removes its active grip', async () => {
  const m = new Machine(lathe), part = partBar(m,23);
  await settleParts(m);
  const { parts } = m;
  const local = new Vector3(1,11,0);
  const point = local.clone().applyQuaternion(part.rotation).add(new Vector3(...part.position));
  assert.ok(parts.grab(part,local.toArray(),point.toArray()));
  parts.moveGrip([point.x,155,point.z]);
  for (let i=0; i<65; i++) m.advance(1/60);
  assert.ok(part.position[1] > 125);
  parts.moveGrip([-270,140,190]);
  for (let i=0; i<65; i++) m.advance(1/60);
  parts.drop();
  await settleParts(m);
  assert.ok(part.position[0] < -225 && part.position[1] < 20);
  assert.ok(parts.grab(part,[0,0,0],part.position));
  m.advance(1/60);
  m.undo();
  assert.ok(!parts.grip && !parts.world && !parts.items.length);
});

test('scene contacts follow visible meshes, ignore click targets, and let loose pieces stack', async () => {
  const m = new Machine(mill), { parts } = m;
  const base = new Group();
  const surface = new Mesh(new BoxGeometry(.18,.04,.16));
  surface.position.y = .02;
  const proxy = new Mesh(new BoxGeometry(.13,.02,.13));
  proxy.position.y = .09;
  proxy.layers.set(1);
  base.add(surface,proxy);
  parts.createScene = () => sceneContacts(base,base,parts,() => base.updateMatrixWorld(true));
  const release = y => parts.create(new m.process.stock({ ...m.blank, length:32,width:25 }), [0,y,0],
    { x:0,y:0,z:0,w:1 });
  release(125);
  await settleParts(m);
  const [first] = parts.items;
  near(first.position[1],40,.15);
  for (let i=0; i<30; i++) {
    surface.position.y += .0005;
    m.advance(1/60);
  }
  await settleParts(m);
  near(first.position[1],55,.15);
  release(120);
  await settleParts(m);
  near(parts.items[1].position[1],69,.2);
  surface.visible = false;
  m.advance(1/60);
  await settleParts(m);
  near(first.position[1],0,.2);
  near(parts.items[1].position[1],14,.2);
});

test('a fast drag cannot pull a piece through a thin visible wall or launch it on release', async () => {
  const m = new Machine(mill), { parts } = m;
  const base = new Group(), wall = new Mesh(new BoxGeometry(.002,.3,.4));
  wall.position.y = .15;
  base.add(wall);
  parts.createScene = () => sceneContacts(base,base,parts,() => base.updateMatrixWorld(true));
  parts.create(new m.process.stock({ ...m.blank, length:32,width:25 }),[-100,60,0],{ x:0,y:0,z:0,w:1 });
  await settleParts(m);
  const [part] = parts.items;
  parts.grab(part,[0,14,0],[-100,14,0]);
  parts.moveGrip([-100,80,0]);
  for (let i=0; i<30; i++) m.advance(1/60);
  parts.moveGrip([180,80,0]);
  for (let i=0; i<60; i++) {
    m.advance(1/60);
    assert.ok(part.position[0]<0,part.position.join(', '));
  }
  const before = part.position[1];
  parts.drop();
  m.advance(1/60);
  assert.ok(part.position[1] <= before+.2);
  await settleParts(m);
  assert.ok(part.position[0] < 0 && part.position[1] < 40);
});
