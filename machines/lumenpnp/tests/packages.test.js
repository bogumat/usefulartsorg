import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { mm, tau } from '../../../engine/mechanics/mechanics.js';
import { Box3, GLTFLoader, MeshoptDecoder, Raycaster, Vector3 } from '../../../engine/rendering/three.js';
import { customBoard } from '../simulation/custom-board.js';
import { importJob, parsePlacements } from '../simulation/import.js';
import { pulseBoard } from '../simulation/pulse.js';

// Envelope in X/Y/Z and solder contacts in X/Z, in mm at KiCad rotation zero.
// VSSOP leads face left and right once the nozzle turns the part across the tape.
const pair = x => [[-x, 0], [x, 0]];
const vssop = [-1, 1].flatMap(side => [-1, -.5, 0, .5, 1].map(z => [side * 2.2, z]));
const wqfn = [[0, 0], ...[-1, 1].flatMap(side => [-.75, -.25, .25, .75].flatMap(pin =>
  [[side * 1.3, pin], [pin, side * 1.3]]))];
const samples = [
  ['C1', 'C_0603_1608Metric', 'c0603', [1.6, .8, .8], pair(.65)],
  ['C2', 'C_1206_3216Metric', 'c1206', [3.2, 1.6, 1.6], pair(1.45)],
  ['R1', 'R_1206_3216Metric', 'r1206', [3.2, .55, 1.6], pair(1.45)],
  ['FB101', 'L_0805_2012Metric', 'bead0805', [2, .85, 1.25], pair(.84)],
  ['FB102', 'R_0603_1608Metric', 'bead0603', [1.6, .8, .8], pair(.65)],
  ['D1', 'D_SOD-323', 'sod323', [2.5, 1, 1.25], pair(1.05)],
  ['D2', 'D_SOD-123F', 'sod123f', [3.5, 1.1, 1.6], pair(1.45)],
  ['U1', 'VSSOP-10_3x3mm_P0.5mm', 'vssop10', [4.9, 1.1, 3], vssop],
  ['U2', 'WQFN-16-1EP_3x3mm_P0.5mm_EP1.6x1.6mm_ThermalVias', 'wqfn16', [3, .8, 3], wqfn],
  ['C3', 'CP_Elec_Panasonic_FK_D6.3_H5.8', 'panasonicFK', [6.8, 5.8, 6.6], pair(2.5)],
];

test('KiCad packages auto-select the matching body and land on their CSV pads', async () => {
  const csv = ['Ref,Val,Package,PosX,PosY,Rot,Side', ...samples.map(([ref, footprint], i) =>
    `${ref},Part ${i},${footprint},${i % 5 * 10},${Math.floor(i / 5) * 12},0,top`)];
  const job = importJob(parsePlacements(csv.join('\n')));
  const file = await readFile(new URL('../assets/model.glb', import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  const { board, parts, dispose } = customBoard(name => scene.getObjectByName(name), job);
  board.position.set(0, 0, 0);
  board.updateMatrixWorld(true);
  for (const [i, part] of parts.entries()) {
    const [ref, , kind, dimensions, contacts] = samples[i];
    const site = job.placements[i];
    assert.equal(site.kind, kind, ref);
    part.position.set((site.x - pulseBoard.x) * mm, 0, (pulseBoard.y - site.y) * mm);
    part.rotation.y = site.angle * tau / 360;
    const bounds = new Box3().setFromObject(part, true);
    const size = bounds.getSize(new Vector3()).divideScalar(mm);
    assert.ok(size.distanceTo(new Vector3(...dimensions)) < .01, ref + ' envelope');
    for (const [x, z] of contacts) {
      const point = y => new Vector3(x, y, z).multiplyScalar(mm).add(part.position);
      const [pin] = new Raycaster(point(-1), new Vector3(0, 1, 0)).intersectObject(part);
      const [pad] = new Raycaster(point(1), new Vector3(0, -1, 0)).intersectObject(board);
      assert.ok(pin && pad?.object.material.name === 'ENIG pads' && pin.point.distanceTo(pad.point) < .01 * mm,
        ref + ' contact at ' + [x, z]);
    }
  }
  dispose();
});
