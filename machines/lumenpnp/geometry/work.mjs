// The fixture and all transferable parts are present in the gallery GLB.
// The workshop moves the same fourteen resistors from pocket to tip to PCB.
import { box, cyl, finish, group, label, pi, ring } from '../../../tools/model-kit/model-kit.mjs';
import { black, red, steel, silver, white, gold, pcb, glass, rubber } from './materials.mjs';
import { board, boardZ, camera, fiducials, height, partHeight, placements, pockets,
  stripZ, worldX, worldZ } from '../simulation/layout.js';

const trace = finish('Masked copper', 0x49a184, .34, .39);
const tape = finish('Carrier paper', 0xeee6ce, .02, .78);
const lensLight = finish('Bottom LEDs', 0xfff2b5);

function screw(parent, x, y, z, r = 3) {
  cyl(parent, steel, x, y, z, r, 1.4, 'y', 16);
  cyl(parent, black, x, y + .71, z, r * .54, .04, 'y', 6);
}

export function vision(base) {
  const lens = group(base, 'BottomCamera', worldX(camera.x), 62, worldZ(camera.y));
  cyl(lens, black, 0, -13, 0, 29.7, 26, 'y', 48);
  cyl(lens, black, 0, .75, 0, 31.2, 1.5, 'y', 64);
  cyl(lens, white, 0, 1.5, 0, 27, 1.4, 'y', 64);
  ring(lens, silver, 0, 2, 0, 27, .65, 'y');
  cyl(lens, rubber, 0, 2.2, 0, 13, 1, 'y', 48);
  for (let i = 0; i < 24; ++i) {
    const a = pi * i / 12;
    box(lens, lensLight, 20 * Math.sin(a), 2.34, 20 * Math.cos(a), 3.7, .4, 2.3, 0, 0, a);
  }
  ring(lens, steel, 0, 2.7, 0, 9, .55, 'y');
  cyl(lens, glass, 0, 2.8, 0, 6.5, .45);
  cyl(lens, black, 0, 3.05, 0, 3.6, .1);
  for (const x of [-32, 32]) {
    box(lens, black, x, .8, 0, 12, 1.6, 14, .5);
    screw(lens, x, 2, 0);
  }
  // The two machine fiducials share a mount in v4.2.
  box(base, black, -167, 65, 120, 56, 6, 20, 2);
  box(base, white, -167, 68, 120, 38, 1, 12, .4);
  for (const x of [-180.634, -154.264]) cyl(base, rubber, x, 68.55, 120, .5, .1);
  for (const x of [-190, -144]) screw(base, x, 68, 120, 2.5);
  box(base, black, -135, 64, 75, 22, 4, 42, 1.5);
  box(base, rubber, -135, 66, 75, 17, .2, 37);
  for (const side of [-1, 1]) {
    box(base, black, -135 + side * 10, 69, 75, 2, 8, 42, .6);
    box(base, black, -135, 69, 75 + side * 20, 20, 8, 2, .6);
  }
  // Calibration disc in its storage recess.
  box(base, black, -248, 64, 74, 66, 4, 66, 2);
  cyl(base, silver, -248, 67, 74, 28, 2, 'y', 56);
  ring(base, black, -248, 67.7, 74, 29.4, 1.4, 'y');
  cyl(base, black, -248, 68, 74, 11, .2);
}

function mount(base, x, side) {
  const z = side * (board.depth / 2 + 8);
  box(base, black, x, 65.7, z, 20, 7.4, 15, 1.2);
  box(base, black, x, 68, z - side * 9, 18, 4.8, 9, .6);
  box(base, black, x, 71.2, z - side * 6.7, 16, 3.6, 2.6, .35);
  cyl(base, steel, x, 69.8, z + side * 2, 5.2, 1);
  cyl(base, red, x, 72, z + side * 2, 4.7, 3.6, 'y', 12);
  screw(base, x, 73.7, z + side * 2);
}

function practiceBoard(base) {
  const { width, depth } = board;
  const work = group(base, 'Board', worldX(board.x), height(boardZ), worldZ(board.y));
  mount(base, -22, 1);
  mount(base, 22, 1);
  mount(base, 0, -1);
  box(work, pcb, 0, -.86, 0, width, 1.6, depth, .36);
  for (const side of [-1, 1]) {
    box(work, white, 0, -.035, side * 21.5, 67, .03, .15);
    box(work, white, side * 33.5, -.035, 0, .15, .03, 43);
    for (let i = -4; i <= 4; i++) {
      const x = side * 29.6, z = i * 3.1;
      cyl(work, gold, x, -.04, z, .93, .06, 'y', 16);
      cyl(work, black, x, -.01, z, .49, .04, 'y', 16);
      box(work, trace, side * 27.3, -.04, z, 3, .03, .3);
      box(work, trace, side * 24.8, -.04, z - i * .32, 2 + Math.abs(i) * .36, .03, .28,
        0, 0, -side * Math.atan(i * .32));
    }
  }
  for (const p of fiducials) {
    const x = p.x - board.x, z = board.y - p.y;
    cyl(work, rubber, x, -.035, z, 1.7, .06);
    cyl(work, gold, x, 0, z, .6, .04);
    ring(work, white, x, 0, z, 2.05, .095, 'y', 24);
  }
  label(work, white, 'USEFUL ARTS', 0, -.014, -17.9, 21, 2.15, -pi / 2);
  label(work, white, '0603   /   PRACTICE', 0, -.014, 18, 21, 1.38, -pi / 2);
  label(work, gold, '01', 29.7, -.009, -18, 3.6, 2.3, -pi / 2);
  for (const p of placements) {
    const x = p.x - board.x, z = board.y - p.y;
    const vertical = p.angle === 90;
    for (const side of [-1, 1]) {
      const dx = vertical ? 0 : side, dz = vertical ? side : 0;
      box(work, gold, x + dx * .79, -.03, z + dz * .79, vertical ? 1.04 : .85,
        .06, vertical ? .85 : 1.04);
      box(work, trace, x + dx * 2.47, -.036, z + dz * 2.47, vertical ? .24 : 2.54, .04, vertical ? 2.54 : .24);
      cyl(work, gold, x + dx * 3.8, -.03, z + dz * 3.8, .33, .05, 'y', 10);
      cyl(work, rubber, x + dx * 3.8, 0, z + dz * 3.8, .17, .03, 'y', 10);
    }
    label(work, white, p.ref, x + (vertical ? 2.5 : 0), -.01, z + (vertical ? 0 : -1.8),
      p.ref.length * .77, 1, -pi / 2);
  }
}

function strip(base) {
  const top = height(stripZ), centre = worldX(pockets[0].x);
  const feeder = group(base, 'Feeder', centre, top, 0);
  box(feeder, black, 0, -6.2, 0, 34, 11.6, 96, 1);
  for (const x of [-15, -5, 5, 15]) box(feeder, black, x, -.18, 0, 1.4, 1.4, 76, .2);
  for (const x of [-10, 10]) box(feeder, rubber, x, -.36, 0, 8, .12, 76);
  for (const z of [-43, 43]) {
    screw(feeder, 0, -.1, z);
    box(feeder, red, 11, -.1, z, 7, .6, 1.8);
  }
  box(feeder, tape, -.5, -.22, 0, 8, .44, 76);
  for (let i = -9; i <= 9; i++) cyl(feeder, black, -3, .01, 4 * i, .72, .04, 'y', 12);
  pockets.forEach((p, i) => {
    const z = worldZ(p.y);
    box(feeder, rubber, 0, -.015, z, 2.06, .03, 1.38);
    const part = group(base, placements[i].ref, worldX(p.x), top, z);
    box(part, white, 0, .18, 0, 1.35, .36, .77);
    box(part, black, 0, .42, 0, 1.08, .16, .8);
    for (const side of [-1, 1]) box(part, silver, side * .65, partHeight / 2, 0, .3, partHeight, .8, .035);
  });
}

export function work(base) {
  practiceBoard(base);
  strip(base);
}
