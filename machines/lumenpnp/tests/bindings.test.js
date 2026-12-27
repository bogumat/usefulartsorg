import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { interactionFor, pausedInspection } from '../../../engine/interactions/interactions.js';
import { Box3, GLTFLoader, MeshoptDecoder, Raycaster, Vector3 } from '../../../engine/rendering/three.js';
import { bind } from '../simulation/bindings.js';
import spec from '../simulation/definition.js';
import { importJob, parsePlacements } from '../simulation/import.js';
import { boardZ, height, nozzles, partHeight, placements, pockets, stripZ, travelZ, worldX, worldZ } from '../simulation/layout.js';
import { driveRadius, peelRadius, reelRadius } from '../simulation/pulse.js';
import { centredFiducial } from '../simulation/vision.js';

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

test('Pulse 12 matches the KiCad top-side position file supplied to OpenPnP', async () => {
  const model = new spec.Model(spec);
  model.selectBoard('pulse');
  const { board, placements } = model.board;
  const file = new URL('../hardware/pulse-12/pulse-12-top.pos', import.meta.url);
  const rows = (await readFile(file, 'utf8')).split(/\r?\n/).filter(line => line && !line.startsWith('#'));
  const targets = new Map(placements.map(p => [p.ref, p]));
  const left = board.x - board.width / 2, bottom = board.y - board.depth / 2;
  assert.equal(rows.length, placements.length);
  for (const row of rows) {
    const [ref, , footprint, x, y, angle, side] = row.trim().split(/\s+/);
    const site = targets.get(ref);
    assert.ok(site && side === 'top', ref);
    targets.delete(ref);
    // KiCad gives four decimals in mm from the board's lower-left corner.
    assert.ok(Math.hypot(site.x - left - Number(x), site.y - bottom - Number(y)) < .0001, ref);
    const offset = /^(SOIC-8|SOT-23)/.test(footprint) ? 90 : 0;
    assert.equal((site.angle + offset - Number(angle) + 360) % 360, 0, ref);
  }
});

// Probe the solder faces of the two-pin packages, SOT-23 and SOIC-8 in local mm.
function contacts({ type, kind = type, length }) {
  if (kind === 'ic') return [-1, 1].flatMap(side =>
    [-1.5, -.5, .5, 1.5].map(pin => [pin * 1.27, side * 2.7]));
  if (kind === 'transistor') return [[-.95, 1.12], [.95, 1.12], [0, -1.12]];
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
  assert.equal(pulse.placements.length, 42);
  const parts = pulse.placements.map(p => rig.node('Pulse' + p.ref));
  const packages = pulse.placements.map(p => pulse.lanes.find(lane => lane.type === p.type));
  assert.equal(new Set(packages).size, 8);
  assert.deepEqual(packages.slice(-2).map(({ slot, code }) => [slot, code]), [[22, '680k'], [23, '1M']]);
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
  // The two opening pairs carry a timer on N1 and a small capacitor on N2.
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
      assert.ok(pad?.object.material.name === 'ENIG pads' && pin && Math.abs(pad.point.y - pin.point.y) < .00003, node.name + ' pad at ' + [x, z]);
    }
  });
  assert.ok(!rig.node('PulseHandParts').visible);
  model.selectBoard('pulse');
  model.toggleTest();
  model.advance(.5);
  rig.update();
  assert.ok(rig.node('PulseHandParts').visible);
  const lit = [];
  board.parent.traverse(node => {
    if (node.material?.name === 'Amber lens' && node.material.emissive.getHex()) lit.push(node);
  });
  assert.equal(lit.length, 6, 'the two LED groups can light independently');
  model.toggleTest();
  rig.update();
  assert.ok(!rig.node('PulseHandParts').visible);
  assert.ok(lit.every(node => !node.material.emissive.getHex()));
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

test('Down camera follows all six fiducials with board axes right and up', () => {
  for (const [id, name, width, pixelHeight] of [['practice', 'Board', 960, 540], ['pulse', 'PulseBoard', 360, 520]]) {
    const model = new spec.Model(spec);
    model.selectBoard(id);
    const root = scene.clone(), rig = bind(root, model);
    const board = rig.node(name), children = root.children.length;
    let lens;
    const renderer = { render(_, camera) { lens = camera; lens.updateMatrixWorld(); } };
    assert.equal(model.board.fiducials.length, 3);
    assert.equal(centredFiducial(model), 0);
    for (const [i, { x, y }] of model.board.fiducials.entries()) {
      assert.ok(model.step());
      model.advance(model.remaining);
      assert.equal(model.action, 'locate');
      assert.equal(centredFiducial(model), i + 1);
      const target = new Vector3(worldX(x), height(boardZ), worldZ(y)).multiplyScalar(.001);
      let scale;
      for (const zoom of [1, 2, 4]) {
        model.downZoom = zoom;
        const before = model.snapshot();
        rig.monitor(renderer, root, width, pixelHeight, false, 'Down camera');
        assert.deepEqual(model.snapshot(), before);
        assert.equal(root.children.length, children);
        const ray = new Raycaster();
        ray.setFromCamera({ x: 0, y: 0 }, lens);
        assert.ok(Math.abs(ray.ray.origin.y - .108) < .00003 && ray.ray.direction.y < -.99999);
        const [hit, mask] = ray.intersectObject(rig.base);
        assert.ok(hit && board.getObjectById(hit.object.id), id + ' optical path is clear');
        assert.equal(hit.object.material.name, 'ENIG pads');
        assert.ok(hit.distance < mask.distance, id + ' fiducial plating clears the dark mask');
        assert.ok(hit.point.distanceTo(target) < .00003, id + ' fiducial centre');

        // A millimetre in X and a millimetre in board Y span equal pixel distances.
        const right = target.clone().add(new Vector3(.001, 0, 0)).project(lens);
        const up = target.clone().add(new Vector3(0, 0, -.001)).project(lens);
        assert.ok(right.x > 0 && Math.abs(right.y) < .00001 && Math.abs(right.z) < 1);
        assert.ok(up.y > 0 && Math.abs(up.x) < .00001 && Math.abs(up.z) < 1);
        assert.ok(Math.abs(right.x * width - up.y * pixelHeight) < .001);
        if (zoom === 1) scale = right.x;
        assert.ok(Math.abs(right.x / scale - zoom) < .001);
      }
    }
  }
});

test('Camera insets draw in separate lower corners and return the renderer to the workshop', () => {
  const model = new spec.Model(spec);
  const root = scene.clone(), rig = bind(root, model);
  const width = 960, height = 560, children = root.children.length;
  // Start with a non-default crop, clear colour and alpha to catch hardcoded resets.
  const original = { viewport: [3, 7, 900, 520], scissor: [15, 9, 720, 480], cropping: false,
    colour: 0x294357, alpha: .6 };
  const state = { ...original }, draws = [];
  const rect = args => args.length === 1 ? args[0].toArray() : args;
  const renderer = {
    getViewport: v => v.fromArray(state.viewport),
    getScissor: v => v.fromArray(state.scissor),
    getScissorTest: () => state.cropping,
    getClearColor: c => c.setHex(state.colour),
    getClearAlpha: () => state.alpha,
    setViewport(...args) { state.viewport = rect(args); },
    setScissor(...args) { state.scissor = rect(args); },
    setScissorTest(enabled) { state.cropping = enabled; },
    setClearColor(colour, alpha = 1) {
      state.colour = colour.isColor ? colour.getHex() : colour;
      state.alpha = alpha;
    },
    render(scene, lens) {
      assert.ok(scene === root && state.cropping);
      assert.deepEqual(state.scissor, state.viewport);
      const [x, y, w, h] = state.viewport;
      assert.ok(w > 0 && h > 0 && x >= 0 && x + w <= width && y >= 0 && y + h <= height);
      assert.equal(lens.aspect, w / h);
      draws.push({ x, y, w, h, direction: lens.getWorldDirection(new Vector3()).y });
    },
  };
  function draw() {
    rig.update();
    rig.renderInsets(renderer, root, width, height);
  }
  model.showFeeds = false;
  draw();
  assert.equal(draws.length, 0);
  assert.deepEqual(state, original);

  model.showFeeds = true;
  const before = model.snapshot();
  draw();
  assert.equal(draws.length, 2);
  const [left, right] = draws;
  assert.ok(draws.every(({ y, h }) => y + h <= height / 2));
  assert.ok(left.x + left.w <= width / 2 && right.x >= width / 2);
  assert.ok(left.direction < -.99999 && right.direction > .99999, 'down at left, up at right');
  assert.deepEqual(state, original);
  assert.equal(root.children.length, children);
  assert.deepEqual(model.snapshot(), before);

  const downRect = () => model.insets.rect('down', width, height);
  model.insets.change('down', width, height, downRect(), 120, -180);
  model.insets.change('down', width, height, downRect(), 60, 40, 'se');
  draws.length = 0;
  draw();
  assert.deepEqual(draws[0], right, 'the other camera keeps its original viewport');
  assert.deepEqual(draws[1], { ...left, x: left.x + 120, y: left.y + 140, w: left.w + 60, h: left.h + 40 },
    'the moved feed draws last with its new size and WebGL origin');
  assert.deepEqual(model.snapshot(), before);

  state.cropping = true;
  renderer.render = () => { throw Error('failed camera draw'); };
  assert.throws(draw, /failed camera draw/);
  assert.deepEqual(state, { ...original, cropping: true });
  assert.equal(root.children.length, children);
  assert.deepEqual(model.snapshot(), before);
});

test('An imported PCB swaps into the Pulse fixture without moving the populated original', () => {
  const model = new spec.Model(spec);
  const rig = bind(scene.clone(), model);
  model.selectBoard('pulse');
  model.toggle();
  model.advance(model.remaining);
  rig.update();
  const original = rig.node('PulseU1'), site = model.board.placements[0];
  model.loadImport({ name: 'Driver.csv', placements: [
    { ref: 'U1', type: 'ic', footprint: 'SOIC-8', value: 'Driver', x: 97, y: 257, angle: 30 },
  ] });
  rig.update();
  const board = rig.node('CustomBoard'), driver = rig.node('CustomPart:U1');
  assert.ok(board.visible && driver.visible && !rig.node('PulseBoard').visible && !original.visible);
  pose(driver, model.board.pockets[0], stripZ);

  model.selectBoard('pulse');
  rig.update();
  assert.ok(!board.visible && !driver.visible && rig.node('PulseBoard').visible && original.visible);
  pose(original, site, boardZ);
});

test('Long KiCad jobs feed both widths past the end of the carrier mesh, even after a reload', () => {
  const csv = [
    'Ref,Val,Package,PosX,PosY,Rot,Side',
    ...Array.from({ length: 48 }, (_, i) => `R${i + 1},10k,R_0603,${i % 12 * 4},${Math.floor(i / 12) * 4},0,top`),
    ...Array.from({ length: 8 }, (_, i) => `U${i + 1},Timer,SOIC-8,${i * 9},24,0,top`),
  ].join('\n');
  const model = new spec.Model(spec), rig = bind(scene.clone(), model);
  model.loadImport(importJob(parsePlacements(csv)));
  rig.update();
  const part = ref => rig.node('CustomPart:' + ref);
  assert.ok(!part('R48').visible && !part('U8').visible);

  const picks = model.job.moves.filter(move => move.descent !== undefined);
  model.toggle();
  for (const index of [47, 55]) {
    const { ref, type } = model.board.placements[index];
    const { pitch } = model.board.lanes.find(lane => lane.type === type);
    const pocket = model.board.pockets[index], previous = picks[index - 1];
    model.advance((previous.time + previous.end) / 2 - model.elapsed);
    model.restore(JSON.parse(JSON.stringify(model.snapshot())));
    rig.update();
    assert.ok(part(ref).visible);
    pose(part(ref), { x: pocket.x, y: pocket.y - pitch / 2 }, stripZ);

    // Follow the last part to the pickup line, then check the vacated pocket.
    model.toggle();
    model.advance(previous.end - model.elapsed);
    rig.update();
    pose(part(ref), pocket, stripZ);
    const tape = part(ref).parent;
    const ray = new Raycaster(part(ref).localToWorld(new Vector3(0, .003, 0)), new Vector3(0, -1, 0));
    model.advance(picks[index].time - model.elapsed);
    rig.update();
    const [seat] = ray.intersectObject(tape);
    assert.ok(seat && Math.abs(seat.distance - .003) < .00003, ref);
  }
  model.advance(model.remaining);
  assert.equal(model.placed, 56);
  assert.equal(model.feedDistance('resistor'), 48 * 4);
  assert.equal(model.feedDistance('ic'), 8 * 8);
  assert.ok(model.undo());
  rig.update();
  assert.ok(!part('R48').visible && !part('U8').visible);
});

test('Changing a CSV slot moves its component, pocket and supply reel together', () => {
  const model = new spec.Model(spec), rig = bind(scene.clone(), model);
  const title = name => rig.targets.get(rig.node(name)).component.title;
  const web = i => {
    const tape = rig.node('Tape' + i);
    const ray = new Raycaster(tape.localToWorld(new Vector3(.0005, .003, .0019)), new Vector3(0, -1, 0));
    // The web between pockets sits 0.06 mm above the package.
    return 3 - 1000 * ray.intersectObject(tape)[0].distance;
  };
  const chip = { ref: 'C1', kind: 'capacitor', footprint: 'C_0805', value: '10n', x: 97, y: 257, angle: 0 };
  model.loadImport({ name: 'Filter.csv', placements: [{ ...chip, type: 'resistor' }] });
  rig.update();
  assert.equal(title('PulseFeeder'), 'Filter.csv · Powered feeders');
  assert.equal(title('ReelRack'), 'Filter.csv · Supply reels');
  const first = rig.node('CustomPart:C1');
  pose(first, model.board.pockets[0], stripZ);
  assert.equal(first.parent, rig.node('Tape0'));
  assert.ok(Math.abs(web(0) - 1.31) < .03);
  assert.ok(!rig.node('Reel6') && !rig.node('Slot22'));

  model.remapImport({ name: 'Filter.csv', placements: [{ ...chip, type: 'r680k' }] });
  rig.update();
  const moved = rig.node('CustomPart:C1');
  assert.equal(first.parent, null);
  pose(moved, model.board.pockets[0], stripZ);
  assert.equal(moved.parent, rig.node('Tape6'));
  assert.ok(Math.abs(web(6) - 1.31) < .03);
  assert.ok(!rig.node('Reel0') && !rig.node('Slot16'));
  assert.ok(rig.node('Reel6').children.length > 0);

  model.selectBoard('pulse');
  rig.update();
  assert.equal(title('PulseFeeder'), 'Pulse 12 · Powered feeders');
  assert.ok(Math.abs(web(0) - .56) < .03);
  assert.ok(Math.abs(web(6) - .56) < .03);
  assert.ok(rig.node('Reel0').children.length > 0);
});

test('A rear SOIC reel faces the opposite way and indexes independently of its front twin', () => {
  const model = new spec.Model(spec), rig = bind(scene.clone(), model);
  const placements = ['slot50', 'slot1', 'slot50'].map((type, i) => ({
    ref: 'U' + i, type, kind: 'ic', footprint: 'SOIC-8', value: type, x: 87 + i * 10, y: 257, angle: 90,
  }));
  model.loadImport({ name: 'Timers.csv', placements });
  rig.update();
  const part = i => rig.node('CustomPart:U' + i);
  const [rear, front] = model.bank.pockets;
  pose(part(0), { ...rear, angle: 180 }, stripZ);
  pose(part(1), front, stripZ);
  pose(part(2), { x: rear.x, y: rear.y + 8, angle: 180 }, stripZ);
  pose(rig.node('PickWindow'), rear, stripZ);
  const reel = rig.node('ReelSlot50'), twin = rig.node('ReelSlot1');
  assert.equal(rig.targets.get(reel.parent).component.view, 'Rear reels');
  assert.ok(reel.getWorldPosition(new Vector3()).z < 0 && twin.getWorldPosition(new Vector3()).z > 0);
  const index = model.job.moves.find(m => m.descent !== undefined);
  model.toggle();
  model.advance((index.time + index.end) / 2);
  rig.update();
  pose(part(2), { x: rear.x, y: rear.y + 4, angle: 180 }, stripZ);
  assert.ok(Math.abs(reel.rotation.x + 4 / reelRadius) < 1e-6);
  assert.equal(Math.abs(twin.rotation.x), 0);
  const drop = model.job.moves.find(m => m.to.placed === 1);
  model.advance(drop.time + .02 - model.elapsed);
  rig.update();
  assert.equal(part(0).parent, rig.node('N1'));
  pose(part(0), placements[0], boardZ);
});

test('A polarised can rides the off-centre 16 mm tape, advances 12 mm and lands stripe-right from either blade', () => {
  const model = new spec.Model(spec), rig = bind(scene.clone(), model);
  const placements = ['slot24', 'slot49', 'slot24'].map((type, i) => ({
    ref: 'C' + i, type, kind: 'panasonicFK', footprint: 'CP_Elec_Panasonic_FK_D6.3_H5.8',
    value: type, x: 87 + i * 10, y: 257, angle: 0,
  }));
  model.loadImport({ name: 'Cans.csv', placements });
  rig.update();
  const part = i => rig.node('CustomPart:C' + i);
  const [front, rear] = model.bank.pockets;
  assert.equal(front.x, model.bank.lanes[0].x + 1.25);
  assert.equal(rear.x, model.bank.lanes[1].x - 1.25);
  pose(part(0), { ...front, angle: 180 }, stripZ);
  pose(part(1), rear, stripZ);
  pose(part(2), { x: front.x, y: front.y - 12, angle: 180 }, stripZ);
  for (const i of [0, 1]) {
    const bounds = new Box3().setFromObject(part(i), true);
    const size = bounds.getSize(new Vector3()).multiplyScalar(1000);
    assert.ok(size.distanceTo(new Vector3(6.8, 5.8, 6.6)) < .01, 'feeder width must not stretch the part');
  }
  const index = model.job.moves.find(m => m.descent !== undefined);
  model.toggle();
  model.advance((index.time + index.end) / 2);
  rig.update();
  pose(part(2), { x: front.x, y: front.y - 6, angle: 180 }, stripZ);
  assert.ok(Math.abs(rig.node('DriveSlot24').rotation.x + 6 / driveRadius) < 1e-6);
  for (const i of [0, 1]) {
    const drop = model.job.moves.find(m => m.to.placed === i + 1);
    model.advance(drop.time + .02 - model.elapsed);
    rig.update();
    assert.equal(part(i).parent, rig.node('N1'));
    pose(part(i), placements[i], boardZ);
  }
});

test('Both tips land on the gold pads of a translated, rotated import', () => {
  const model = new spec.Model(spec);
  const rig = bind(scene.clone(), model);
  model.loadImport({ name: 'Controller.csv', placements: [
    { ref: 'Q3', type: 'capacitor', kind: 'transistor', footprint: 'SOT-23', value: 'FET', x: 76, y: 242, angle: -45 },
    { ref: 'U7', type: 'slot26', kind: 'ic', footprint: 'SOIC-8', value: 'Driver', x: 118, y: 272, angle: 90 },
  ] });
  const mount = { x: 1.2, y: -.8, angle: 1.5 };
  model.beginRegistration(mount);
  rig.update();
  const board = rig.node('CustomBoard');
  pose(board, { x: 98.2, y: 256.2, angle: 1.5 }, boardZ);
  model.setRegistration({ mount, correction: mount });
  model.toggle();

  // Inspect both packages at the bottom of the stroke, just before release.
  const drops = model.job.moves.filter(move => move.to.placed > move.from.placed);
  for (const [i, site] of model.board.placements.entries()) {
    model.advance((drops[i].time + drops[i].end) / 2 - model.elapsed);
    rig.update();
    const part = rig.node('CustomPart:' + site.ref), tip = rig.node(i ? 'N1' : 'N2');
    const lane = model.board.lanes.find(l => l.type === site.type);
    assert.ok(part.parent === tip);
    pose(tip, { ...site, angle: site.angle - (lane.rear ? 180 : 0) }, boardZ + lane.height);
    for (const [x, z] of contacts(lane)) {
      const at = y => part.localToWorld(new Vector3(x, y, z).multiplyScalar(.001));
      const [pin] = new Raycaster(at(-1), new Vector3(0, 1, 0)).intersectObject(part);
      const [pad] = new Raycaster(at(1), new Vector3(0, -1, 0)).intersectObject(board);
      assert.ok(pin && pad?.object.material.name === 'ENIG pads' && pin.point.distanceTo(pad.point) < .00003, site.ref);
    }
  }
  model.advance(model.remaining);
  rig.update();
  for (const site of model.board.placements) pose(rig.node('CustomPart:' + site.ref), site, boardZ);
});
