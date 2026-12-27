import { box, cyl, finish, group, label, pi, ring, save, wire } from '../../../tools/model-kit/model-kit.mjs';
import { worldX, worldZ, start, nozzles, height, travelZ } from '../simulation/layout.js';
import { carriers, poseChain } from '../simulation/chains.js';
import { black, aluminium, rubber, red, blue, silver, steel, white, glass, gold } from './materials.mjs';
import { frame } from './frame.mjs';
import { work, vision } from './work.mjs';
import { pulse } from './pulse.mjs';
import { feeders } from './feeders.mjs';
import { reels } from './reels.mjs';

const base = group(null, 'LumenPnP');
frame(base);
vision(base);
work(base);
pulse(base);
feeders(base);
reels(base);

// The gantry and carriage share the camera datum. The cross rail is 10 mm
// forward of it. Only the rotating shafts and tips turn on the Z slides.
const gantry = group(base, 'Gantry', 0, 0, worldZ(start.y));
const head = group(gantry, 'Head', worldX(start.x));
const sides = [-1, 1];
const tube = [finish('N1 hose', 0xec3538, .1, .26), finish('N2 hose', 0x1474e2, .1, .26)];
const light = finish('Top LEDs', 0xfff4bc);
const purple = finish('Control board', 0x4c3363, .18, .32);

function bolt(part, x, y, z, axis = 'z', r = 2.5) {
  cyl(part, steel, x, y, z, r, 1.6, axis, 12);
  cyl(part, rubber, x, y + (axis === 'y' ? .82 : 0), z + (axis === 'z' ? .82 : 0), r / 2, .1, axis, 6);
}

function beam() {
  box(gantry, aluminium, 0, 164, 10, 600, 20, 20, .6);
  box(gantry, rubber, 0, 174, 10, 595, .3, 5);
  box(gantry, steel, 0, 164, 23, 525, 12, 7, .45);
  for (const side of sides) {
    box(gantry, silver, 0, 164 + side * 4, 26.5, 525, .75, .32);
    box(gantry, rubber, 0, 156, 10 + side * 19, 655, 6, 1.7);
    const x = side * 290;
    box(gantry, steel, x, 140, 10, 28, 10, 44, 1);
    box(gantry, black, x, 147, 10, 46, 5, 58, 2);
    box(gantry, red, x, 152, 10, 47, 6, 57, 1.3);
    box(gantry, red, x, 166, 23, 29, 24, 6, 1);
    box(gantry, red, x, 175, 10, 29, 5, 26, 1);
    for (const dx of [-9, 9]) {
      bolt(gantry, x + dx, 177.6, 10, 'y');
      bolt(gantry, x + dx, 164, 26);
      for (const z of [-12, 32]) bolt(gantry, x + dx, 155, z, 'y');
    }
    box(gantry, black, x, 132, 34, 21, 30, 8, 1.6);
    for (const offset of [-7, 7]) bolt(gantry, x + offset, 123, 38);
  }
  for (let x = -250; x <= 250; x += 25) {
    cyl(gantry, black, x, 164, 26.6, 2.62, .2, 'z', 12);
    bolt(gantry, x, 164, 26.1, 'z', 2);
  }
  // End brackets, stepper body, drive pulley and tensioner.
  for (const side of sides) {
    box(gantry, red, side * 318, 146, 10, 67, 7, 49, 2);
    const x = side * 327;
    cyl(gantry, steel, x, 156, 10, 18.5, 12);
    cyl(gantry, rubber, x, 156, 10, 19.7, 6.3);
    for (const level of [151, 161]) cyl(gantry, silver, x, level, 10, 20, 1);
    bolt(gantry, x, 162.3, 10, 'y', 4);
  }
  box(gantry, black, -327, 123, 10, 42, 40, 42, 2);
  for (const y of [106, 140]) box(gantry, steel, -327, y, 10, 42.2, 6, 42.2, 2);
  box(gantry, red, 328, 165, 10, 51, 6, 47, 2);
  for (const x of [308, 328, 348]) bolt(gantry, x, 168, 10, 'y', 3);
  box(gantry, aluminium, -22, 169, -25, 593, 3, 36, .6);
  box(gantry, black, -24, 174, -42, 592, 9, 2);
  box(gantry, red, -323, 163, -18, 62, 10, 20, 1.5);
  for (const x of [-339, -311]) bolt(gantry, x, 168, -19, 'y');
}

function topCamera() {
  box(head, black, 0, 138, 22, 42, 11, 56, 2);
  box(head, purple, 0, 130, 0, 35, 4, 32, .8);
  cyl(head, black, 0, 120, 0, 12, 20, 'y', 32);
  ring(head, steel, 0, 113, 0, 10, 1, 'y');
  cyl(head, glass, 0, 109.5, 0, 7.8, 1.8);
  ring(head, black, 0, 109, 0, 18, 5, 'y');
  ring(head, light, 0, 106, 0, 18, 2.8, 'y');
  for (const x of [-16, 16]) box(head, black, x, 119, 10, 5, 22, 6, .8);
}

function carriage() {
  box(head, steel, 0, 164, 31, 46, 30, 11, 1.4);
  box(head, black, 0, 163, 38, 80, 86, 6, 2);
  box(head, aluminium, 0, 165, 42, 77, 82, 3, 1);
  // Z drive is fixed to the carriage. The belt's two strands raise and
  // lower opposite slides. The upper pulley also carries an index mark.
  box(head, black, 0, 211, 16, 42, 42, 39, 2.5);
  for (const z of [-3, 33]) box(head, steel, 0, 211, z, 42, 42, 6, 2);
  box(head, red, 0, 211, 38, 53, 46, 8, 3);
  for (const x of [-16, 16]) for (const y of [195, 227]) bolt(head, x, y, 42.4);
  for (const y of [122, 211]) {
    cyl(head, steel, 0, y, 48, 9, 11, 'z');
    cyl(head, rubber, 0, y, 48, 10, 7, 'z');
    cyl(head, silver, 0, y, 53, 10, 1.5, 'z');
    bolt(head, 0, y, 54, 'z', 3);
  }
  for (const x of [-9, 9]) box(head, rubber, x, 166.5, 48, 2, 89, 7);
  box(head, black, 0, 164, 55, 16, 53, 3, 1);
  label(head, white, 'OPULO', 0, 179, 56.55, 13, 3.2);
  box(head, red, 0, 170, 56.55, 11, 1.4, .3);
  for (const x of [-24, 24]) {
    box(head, steel, x, 162, 47, 12, 100, 7, .55);
    for (const y of [118, 143, 168, 193, 206]) bolt(head, x, y, 50.6, 'z', 2);
  }
  // Chain attachment and the small interface board behind the stepper.
  box(head, black, 0, 215, -16, 38, 23, 26, 2);
  box(head, purple, 0, 216, -32, 46, 34, 2);
  for (const x of [-16, 0, 16]) {
    box(head, white, x, 223, -35, 11, 8, 6, .7);
    wire(head, rubber, [[x, 224, -36], [x, 227, -43], [x, 213, -45], [0, 210, -25]], 2, 10);
  }
}

function spindle({ x, y }, i) {
  const z = -y, side = i ? 1 : -1, colour = i ? blue : red;
  const slide = group(head, 'Slide' + (i + 1), x, height(travelZ), z);
  box(slide, steel, 0, 72, -12, 26, 36, 9, 1);
  box(slide, colour, 0, 70, -7, 29, 51, 8, 1.4);
  box(slide, black, 0, 64, 0, 24, 38, 24, 1.8);
  for (const h of [47, 81]) box(slide, steel, 0, h, 0, 24, 5, 24, 1);
  for (const dx of [-8, 8]) {
    bolt(slide, dx, 47, 12, 'z', 1.8);
    bolt(slide, dx, 81, 12, 'z', 1.8);
  }
  box(slide, colour, 0, 59, 12, 21, 9, 2, 1);
  label(slide, white, 'N' + (i + 1), 0, 59, 13.05, 8, 4.8);
  cyl(slide, black, 0, 89, 0, 5, 14);
  cyl(slide, silver, 0, 96, 0, 6, 7, 'y', 6);
  cyl(slide, colour, 0, 101, 0, 5.7, 4);
  // A short flexible loop seats deep inside the fitting at both Z limits.
  wire(head, tube[i], [[x, 169, z], [x, 208, z], [x + side * 9, 227, 54],
    [x + side * 12, 228, 15], [x + side * 7, 218, -16], [x * .68, 219, -29]], 2);
  wire(head, rubber, [[x + side * 7, 150, 64], [x + side * 19, 178, 70],
    [side * 43, 216, 44], [side * 39, 216, 5], [x, 210, -25]], 1.7);
  const shaft = group(slide, 'N' + (i + 1));
  cyl(shaft, silver, 0, 37, 0, 3, 16);
  cyl(shaft, steel, 0, 28, 0, 5.5, 11);
  cyl(shaft, gold, 0, 21, 0, 4.4, 6, 'y', 8);
  cyl(shaft, black, 0, 16, 0, 3.8, 6);
  cyl(shaft, steel, 0, 13, 0, 6, 2.5);
  cyl(shaft, black, 0, 10, 0, 7, 3);
  cyl(shaft, silver, 0, 7, 0, 3.4, 4, 'y', 20, 1.4);
  cyl(shaft, steel, 0, 3.5, 0, 1.4, 3, 'y', 16, .65);
  cyl(shaft, black, 0, 1, 0, i ? .32 : .47, 2, 'y', 16);
  box(shaft, white, 0, 10, 6.98, 1.2, 2.7, .1);
}

function cableCarriers() {
  for (const { axis, count, radius } of carriers) {
    const alongX = axis === 'X';
    const track = alongX ? group(gantry, 'XChain', 0, 179, -25) : group(base, 'YChain', -340, 89, 0);
    if (!alongX) {
      track.rotation.y = pi / 2;
      box(base, aluminium, -340, 79, -128, 36, 4, 370, .8);
      for (const z of [-48, 42]) box(base, black, -340, 63.5, z, 24, 27, 15, 1);
    }
    const links = Array.from({ length: count }, (_, i) => {
      const link = group(track, axis + 'Link' + i);
      for (const side of sides) {
        box(link, black, 0, 0, side * 15, 15.6, 15, 3.5, 1.8);
        cyl(link, black, 6, 0, side * 16.8, 4.5, 1.6, 'z', 12);
        box(link, black, 0, side * 6, 0, 10, 2, 29);
      }
      box(link, black, 0, 0, 0, 16, 7, 23);
      return link;
    });
    poseChain(links, radius, alongX ? worldX(start.x) : 20 - worldZ(start.y));
  }
}

beam();
topCamera();
carriage();
nozzles.forEach(spindle);
cableCarriers();
await save(base, process.argv[2]);
