import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { interactionFor, pausedInspection } from '../../../engine/interactions/interactions.js';
import { Box3, GLTFLoader, MeshoptDecoder, Raycaster, Vector3 } from '../../../engine/rendering/three.js';
import { bind } from '../simulation/bindings.js';
import spec from '../simulation/definition.js';
import { boardZ, height, nozzles, partHeight, placements, pockets, stripZ, travelZ, worldX, worldZ } from '../simulation/layout.js';
import { driveRadius, peelRadius, reelRadius } from '../simulation/pulse.js';

const file = await readFile(new URL('../assets/model.glb', import.meta.url));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const { scene } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');

function pose(node, { x, y, angle = 0 }, z) {
  const position = node.getWorldPosition(new Vector3()).multiplyScalar(1000);
  const target = new Vector3(worldX(x), height(z), worldZ(y));
  assert.ok(position.distanceTo(target) < .03, node.name + ' at ' + position.toArray() + ' vs ' + target.toArray());
  const direction = new Vector3(1, 0, 0).transformDirection(node.matrixWorld);
  const radians = angle * Math.PI / 180;
  assert.ok(direction.distanceTo(new Vector3(Math.cos(radians), 0, -Math.sin(radians))) < .001, node.name + ' rotation');
}

test('LumenPnP · both tips carry parts from the strip to the PCB in world coordinates', () => {
  const model = new spec.Model(spec);
  const rig = bind(scene.clone(), model);
  const tips = nozzles.map((_, i) => rig.base.getObjectByName('N' + (i + 1)));
  const parts = placements.map(p => rig.base.getObjectByName(p.ref));
  rig.update();
  parts.forEach((node, i) => pose(node, pockets[i], stripZ));
  model.toggle();
  const carried = new Set();
  for (let frame = 0; frame < 600 && model.placed < 2; frame++) {
    model.advance(.05);
    rig.update();
    nozzles.forEach((offset, i) => {
      const point = { x: model.x + offset.x, y: model.y + offset.y, angle: model.angles[i] };
      const z = i ? 2 * travelZ - model.z : model.z;
      pose(tips[i], point, z);
      if (model.held[i] != null) {
        carried.add(i);
        pose(parts[model.held[i]], point, z - partHeight);
      }
    });
  }
  assert.equal(carried.size, 2);
  model.advance(model.remaining);
  rig.update();
  assert.ok(model.complete);
  const board = rig.base.getObjectByName('Board');
  parts.forEach((node, i) => {
    pose(node, placements[i], boardZ);
    const bounds = new Box3().setFromObject(node, true);
    const size = bounds.getSize(new Vector3()).multiplyScalar(1000);
    const expected = placements[i].angle ? [.8, .5, 1.6] : [1.6, .5, .8];
    assert.ok(size.distanceTo(new Vector3(...expected)) < .03, node.name + ' footprint');
    // Cast down through the centre of each end cap to its own pad.
    for (const x of [-.00065, .00065]) {
      const ray = new Raycaster(node.localToWorld(new Vector3(x, .001, 0)), new Vector3(0, -1, 0));
      const [pad] = ray.intersectObject(board);
      assert.ok(pad && Math.abs(bounds.min.y - pad.point.y) < .00003, node.name + ' contact');
    }
  });
  model.undo();
  rig.update();
  parts.forEach((node, i) => pose(node, pockets[i], stripZ));
});

// Probe the solder faces of the two-pin packages, SOT-23 and SOIC-8 in local mm.
function contacts({ type, length }) {
  if (type === 'ic') return [-1, 1].flatMap(side =>
    [-1.5, -.5, .5, 1.5].map(pin => [pin * 1.27, side * 2.7]));
  if (type === 'transistor') return [[-.95, 1.12], [.95, 1.12], [0, -1.12]];
  return [[-length * .4, 0], [length * .4, 0]];
}

test('LumenPnP · mixed packages ride at their own height and stay on the correct PCB', () => {
  const model = new spec.Model(spec);
  const rig = bind(scene.clone(), model);
  model.toggle();
  model.advance(model.remaining);
  rig.update();
  const practice = rig.node('R1');
  pose(practice, placements[0], boardZ);

  model.selectBoard('pulse');
  const pulse = model.board;
  assert.equal(pulse.placements.length, 40);
  const parts = pulse.placements.map(p => rig.node('Pulse' + p.ref));
  const packages = pulse.placements.map(p => pulse.lanes.find(lane => lane.type === p.type));
  assert.equal(new Set(packages).size, 6);
  rig.update();
  pulse.pockets.forEach(({ x, y, offset }, i) => pose(parts[i], { x, y: y - offset }, stripZ));

  const carried = new Map();
  // Sample at every job step, including both picks and both rotation corrections.
  for (let step = 0; !model.complete && step < 4 * parts.length; step++) {
    model.step();
    model.advance(model.remaining);
    rig.update();
    pose(practice, placements[0], boardZ);
    model.held.forEach((index, i) => {
      if (index == null) return;
      const x = model.x + nozzles[i].x, y = model.y + nozzles[i].y;
      const z = i ? 2 * travelZ - model.z : model.z;
      pose(parts[index], { x, y, angle: model.angles[i] }, z - packages[index].height);
      carried.set(index, i);
    });
  }
  assert.ok(model.complete);
  assert.equal(carried.size, parts.length);
  // The two opening pairs carry a large driver on N1 and a small capacitor on N2.
  assert.deepEqual([0, 1, 2, 3].map(i => [pulse.placements[i].type, carried.get(i)]),
    [['ic', 0], ['capacitor', 1], ['ic', 0], ['capacitor', 1]]);

  model.selectBoard('practice');
  model.resetMaterial();
  rig.update();
  pose(practice, pockets[0], stripZ);
  const board = rig.node('PulseBoard');
  parts.forEach((node, i) => {
    pose(node, pulse.placements[i], boardZ);
    const { min, max } = new Box3().setFromObject(node, true);
    assert.ok(Math.abs((max.y - min.y) * 1000 - packages[i].height) < .03, node.name + ' package height');
    for (const [x, z] of contacts(packages[i])) {
      const at = y => node.localToWorld(new Vector3(x, y, z).multiplyScalar(.001));
      const [pad] = new Raycaster(at(1), new Vector3(0, -1, 0)).intersectObject(board);
      const [pin] = new Raycaster(at(-1), new Vector3(0, 1, 0)).intersectObject(node);
      assert.ok(pad && pin && Math.abs(pad.point.y - pin.point.y) < .00003, node.name + ' pad at ' + [x, z]);
    }
  });
});

test('LumenPnP · a powered pick indexes only its own reel, drive, tape and remaining parts', () => {
  const model = new spec.Model(spec);
  model.selectBoard('pulse');
  const { lanes, placements, pockets } = model.board;
  const rig = bind(scene.clone(), model);
  rig.update();
  const position = node => node.getWorldPosition(new Vector3()).multiplyScalar(1000);
  const initial = lanes.map((_, i) => position(rig.node('Tape' + i)));
  const distances = Object.fromEntries(lanes.map(lane => [lane.type, 0]));
  function check(rig, picked) {
    rig.update();
    lanes.forEach(({ type }, i) => {
      const distance = distances[type];
      const motion = position(rig.node('Tape' + i)).sub(initial[i]);
      assert.ok(motion.distanceTo(new Vector3(0, 0, -distance)) < .03, type + ' tape');
      for (const [name, radius] of [['Reel', reelRadius], ['Drive', driveRadius],
        ['UpperPeel', peelRadius], ['LowerPeel', -peelRadius]]) {
        const angle = rig.node(name + i).rotation.x;
        assert.ok(Math.abs(angle * radius + distance) < .03, type + ' ' + name);
      }
    });
    for (let i = picked; i < placements.length; i++) {
      const { type, ref } = placements[i], { x, y, offset } = pockets[i];
      pose(rig.node('Pulse' + ref), { x, y: y - offset + distances[type] }, stripZ);
    }
  }

  for (const [i, { type, ref }] of placements.entries()) {
    const index = lanes.findIndex(lane => lane.type === type), lane = lanes[index];
    // Each part must arrive over a recessed pocket at the fixed window.
    const part = rig.node('Pulse' + ref);
    pose(part, pockets[i], stripZ);
    const ray = new Raycaster(part.localToWorld(new Vector3(0, .003, 0)), new Vector3(0, -1, 0));
    assert.ok(model.nextPick());
    model.advance(model.until - model.elapsed - .55); // just lifted, before indexing
    check(rig, i + 1);
    const tape = rig.node('Tape' + index);
    const [seat] = ray.intersectObject(tape);
    assert.ok(seat && Math.abs(seat.distance - .003) < .00003, ref + ' pocket floor');
    model.advance(.55 / 2);
    assert.equal(model.feeding, type);
    distances[type] += lane.pitch / 2;
    check(rig, i + 1);
    // The same ray now hits the raised web between consecutive pockets.
    const [web] = ray.intersectObject(tape);
    assert.ok(web && web.distance < seat.distance - lane.height / 1000, ref + ' carrier web');
    pose(part, pockets[i], travelZ - lane.height);
    if (i === 0) {
      // U2 is halfway to the window under the raised U1, even on reopen.
      const reopened = new spec.Model(spec);
      reopened.restore(JSON.parse(JSON.stringify(model.snapshot())));
      assert.ok(reopened.locked && !reopened.running);
      check(bind(scene.clone(), reopened), 1);
    }
    model.advance(model.remaining);
    distances[type] += lane.pitch / 2;
    check(rig, i + 1);
  }
});

test('LumenPnP · stations remain inspectable while paused and job motion locks head dragging', () => {
  const model = new spec.Model(spec);
  const { base, targets } = bind(scene.clone(), model);
  const target = name => targets.get(base.getObjectByName(name));
  const views = { Head: 'Nozzles', Board: 'Practice PCB', BottomCamera: 'Up camera', Feeder: 'Practice strip',
    PulseBoard: 'Pulse PCB', PulseFeeder: 'Feeders', ReelRack: 'Reels' };
  for (const [name, view] of Object.entries(views)) assert.equal(pausedInspection(target(name), 'Fit').view, view);
  const head = target('Head'), { drag } = interactionFor(head);
  const context = { planeDrag: ([x, z], move) => (dx, dz) => move(x + dx, z + dz) };
  const { x, y } = model;
  drag(head, context)(10, 15);
  assert.deepEqual([model.x, model.y], [x + 10, y - 15]);
  model.toggle();
  drag(head, context)?.(-10, -15);
  assert.deepEqual([model.x, model.y], [x + 10, y - 15]);
});

test('Up camera sees the actual component from below at each magnification', () => {
  const model = new spec.Model(spec);
  model.selectBoard('pulse');
  const root = scene.clone(), rig = bind(root, model);
  const original = root.children.length;
  let lens;
  const renderer = { render(_, camera) { lens = camera; lens.updateMatrixWorld(); } };
  for (const [width, height, name] of [[1000, 700, 'PulseU1'], [360, 520, 'PulseC1']]) {
    assert.ok(model.nextAlignment());
    model.advance(model.remaining);
    const part = rig.node(name);
    let previous;
    for (const zoom of [1, 2, 4]) {
      model.cameraZoom = zoom;
      rig.monitor(renderer, root, width, height, false);
      const ray = new Raycaster();
      ray.setFromCamera({ x: 0, y: 0 }, lens);
      assert.ok(ray.ray.direction.y > .99999);
      const [hit] = ray.intersectObject(rig.base);
      assert.ok(hit && part.getObjectById(hit.object.id), 'optical centre hits ' + name);
      const point = part.localToWorld(new Vector3(.001, 0, 0)).project(lens);
      if (previous) assert.ok(Math.abs(point.y / previous.y - 2) < .001);
      previous = point;
      assert.equal(root.children.length, original, 'monitor light must leave with the feed');
    }
  }
});
