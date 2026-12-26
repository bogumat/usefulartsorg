import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { GLTFLoader, MeshoptDecoder, Vector3 } from '../../../engine/rendering/three.js';
import { bind } from '../simulation/bindings.js';
import spec from '../simulation/definition.js';
import { importJob, parsePlacements } from '../simulation/import.js';
import { boardZ, camera, height, nozzles, stripZ, travelZ, worldX, worldZ } from '../simulation/layout.js';
import {
  aimPickup, beginTeaching, cancelTeaching, nudgePickup, startTeachingMove, teachingSlots,
} from '../simulation/teaching.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, a + ' vs ' + b);

function finishMove(m, next) {
  assert.ok(startTeachingMove(m));
  assert.ok(m.busy);
  m.advance(10);
  assert.equal(m.teaching.stage, next);
  assert.ok(!m.busy);
}

test('Teaching mounts the selected reel, feeds one pocket, lifts the real part and returns it to the tape', async () => {
  const file = await readFile(new URL('../assets/model.glb', import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  const m = new spec.Model(spec);
  m.selectBoard('pulse');
  m.timeScale = 20;
  const rig = bind(scene, m);
  const reel = rig.node('Reel5'), tape = rig.node('Tape5'), supply = rig.node('Tangent5'), part = rig.node('PulseU1');
  const position = () => part.getWorldPosition(new Vector3()).multiplyScalar(1000);
  const t = beginTeaching(m, 'ic');
  rig.update();
  assert.ok(!tape.visible && !reel.visible && !supply.visible && rig.node('Tape0').visible);
  assert.equal(m.pickIndex, t.index);
  finishMove(m, 'thread');
  rig.update();
  assert.ok(reel.visible && !supply.visible);
  assert.ok(startTeachingMove(m));
  m.advance(.5);
  rig.update();
  assert.ok(supply.visible && !tape.visible);
  assert.ok(supply.scale.z > 0 && supply.scale.z < 1);
  m.advance(3);
  rig.update();
  assert.ok(supply.visible && tape.visible);
  close(position().z, worldZ(t.pocket.y) + 8);
  finishMove(m, 'locate');
  rig.update();
  close(position().z, worldZ(t.pocket.y));
  aimPickup(m);
  assert.ok(!startTeachingMove(m), 'the initial view is deliberately off-centre');
  nudgePickup(m, 1.25, -.7);
  finishMove(m, 'held');
  rig.update();
  assert.equal(m.held[0], 0);
  assert.equal(part.parent, rig.node('N1'));
  close(m.x + nozzles[0].x, t.pocket.x + .1);
  close(position().x, worldX(t.pocket.x));
  close(position().y, height(travelZ - t.lane.height));
  finishMove(m, 'save');
  rig.update();
  assert.equal(part.parent, tape);
  close(position().y, height(stripZ));
  assert.equal(m.placed, 0);
  assert.equal(m.feedDistance('ic'), 0);
  assert.ok(m.finishTeaching(t.type, t.offset));
  assert.ok(!m.canUndo);
  // The resumed machine picks at the measured offset but puts the actual
  // component centre above both the camera and the pad before release.
  m.restore(m.snapshot());
  assert.ok(m.nextPick());
  m.advance(10);
  close(m.x + nozzles[0].x, t.pocket.x + .1);
  assert.deepEqual(m.board.pockets[2].calibrated, t.offset, 'U2 uses the same taught pickup');
  assert.ok(m.nextAlignment());
  m.advance(10);
  rig.update();
  close(position().x, worldX(camera.x));
  close(position().z, worldZ(camera.y));
  const release = m.job.moves.find(move => move.to.placed === 1);
  m.toggle();
  m.advance((release.time + .01 - m.elapsed) / m.timeScale);
  rig.update();
  assert.equal(m.held[0], 0);
  close(position().x, worldX(m.board.placements[0].x));
  close(position().z, worldZ(m.board.placements[0].y));
  close(position().y, height(boardZ));
  const invalid = m.snapshot();
  invalid.setups.pulse.pickups.ic = { x: .12, y: .12 };
  assert.throws(() => m.restore(invalid), /pickup position/);
});

test('A remapped reel teaches the planned nozzle and can be cancelled with a component held', () => {
  const m = new spec.Model(spec);
  assert.equal(beginTeaching(m, 'ic'), null);
  const rows = parsePlacements('Ref,Val,Package,PosX,PosY,Rot,Side\nU1,555,SOIC-8,0,0,0,top\nC1,100n,C_0805,6,2,0,top');
  m.loadImport(importJob(rows, { [rows[1].group]: 'r1m' }));
  m.setupReel('ic', 'ic', 'empty');
  assert.deepEqual(teachingSlots(m).map(l => l.slot), [23], 'skip unused and faulted lanes');
  const before = m.snapshot();
  const t = beginTeaching(m, 'r1m');
  assert.equal(t.tip, 1);
  assert.equal(t.lane.kind, 'capacitor');
  for (const next of ['thread', 'advance', 'locate']) finishMove(m, next);
  aimPickup(m);
  nudgePickup(m, 1.15, -.7);
  finishMove(m, 'held');
  assert.equal(m.held[1], 1);
  assert.ok(!m.finishTeaching(t.type, t.offset), 'return the part before saving');
  assert.ok(!m.selectBoard('pulse'));
  assert.ok(!m.nextPick());
  assert.deepEqual(m.snapshot(), before);
  cancelTeaching(m);
  assert.equal(m.downZoom, 1);
  assert.deepEqual(m.held, [null, null]);
  assert.deepEqual(m.snapshot(), before);
});
