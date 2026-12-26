import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { interactionFor, pausedInspection } from '../../../engine/interactions/interactions.js';
import { Box3, GLTFLoader, MeshoptDecoder, Raycaster, Vector3 } from '../../../engine/rendering/three.js';
import { bind } from '../simulation/bindings.js';
import spec from '../simulation/definition.js';
import { boardZ, height, nozzles, partHeight, placements, pockets, stripZ, travelZ, worldX, worldZ } from '../simulation/layout.js';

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

test('LumenPnP · stations remain inspectable while paused and job motion locks head dragging', () => {
  const model = new spec.Model(spec);
  const { base, targets } = bind(scene.clone(), model);
  const target = name => targets.get(base.getObjectByName(name));
  const views = { Head: 'Nozzles', Board: 'PCB', BottomCamera: 'Vision', Feeder: 'Strip' };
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
