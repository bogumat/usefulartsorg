// Powered feeders on the front extrusion. Local +Z points back to the reel,
// with the tape pocket floor at Y=0 and the fixed pickup line at Z=0.
import * as T from 'three';
import { box, cyl, finish, group, label, pi, put, tau } from '../../../tools/model-kit/model-kit.mjs';
import { height, stripZ, worldX, worldZ } from '../simulation/layout.js';
import { driveRadius, lanes, peelRadius, pickY } from '../simulation/pulse.js';
import { aluminium, black, gold, pcb, red, rubber, silver, steel, white } from './materials.mjs';

const carrier = finish('Embossed carrier', 0x414853, .12, .39);
const film = finish('Peel film', 0xbdeaff, .23, .22, .16);
const brass = finish('Peel gears', 0xeca83b, .59, .26);
const sides = [-1, 1];
const codes = ['330R', 'LED', '100n', 'FET', 'SOD', 'SOIC'];

function rect(x, z, w, d) {
  const u = w/2, v = d/2;
  return new T.Shape([[-u,-v], [u,-v], [u,v], [-u,v]].map(([a,b]) => new T.Vector2(x+a, z+b)));
}

function carrierTape(g, { width, pitch, length, depth, height }, i) {
  const tape = group(g, 'Tape' + i);
  const mat = i < 3 ? white : carrier;
  // One continuous length. Its tail emerges from the nose. The supply end
  // overlaps the input guide beneath the opaque bridge even at full travel.
  const edge = -width/2, front = -11.75, back = 84;
  const shape = rect(0, (front+back)/2, width, back-front);
  const holeX = edge+1.75;
  for (let z = -10; z < back; z += 4) {
    const hole = new T.Path();
    hole.absarc(holeX,z,.75,0,tau);
    shape.holes.push(hole);
  }
  const wall = height + .06;
  for (let z = -8; z < back; z += pitch) {
    const w = length + .42, d = depth + .46;
    shape.holes.push(rect(.5,z,w,d));
    // Recessed pockets with a dark, flat seat under each actual package.
    box(tape, i < 3 ? steel : rubber, .5,-.1,z, w+.12,.2,d+.12);
  }
  put(tape, mat, new T.ExtrudeGeometry(shape, { bevelEnabled: false, depth: wall, curveSegments: 5 }),
    0,wall,0, pi/2);
}

// A fixed metal guide clips the edges of the moving tape. Two red pointers
// identify the pick line even when the head is at the other end of the bed.
function window(g, { width, slot }, i) {
  const span = width/2;
  box(g, black, 0,-4.4,4, 14.8,8,49, .8);
  box(g, silver, 0,-.32,4, 13.9,.18,48);
  for (const s of sides) {
    const side = s * (span + .27);
    const rail = 7.26 - span - .27;
    box(g, black, side + s*rail/2,1.03,4, rail,2.85,48, .23);
    box(g, steel, side - s*.11,2.47,5, .85,.25,45);
    box(g, red, side + s*.22,2.58,0, .92,.25,1.28);
    const marker = new T.Shape([[side-s*.3,-1.45], [side-s*1.7,0], [side-s*.3,1.45]]
      .map(([x,z]) => new T.Vector2(x,z)));
    put(g, red, new T.ShapeGeometry(marker), 0,2.66,0,-pi/2);
  }
  box(g, red, 0,3.34,-22, 14.8,1.8,6, .55);
  box(g, black, 0,4.3,-22, 13.3,.55,4.7);
  label(g, white, String(slot), -4.25,4.62,-22, 3.5,2.36, -pi/2);
  label(g, gold, codes[i], 2.27,4.62,-22, 6.2,1.83, -pi/2);
  for (const s of sides) {
    cyl(g, steel, s*6,2.64,-17.4, .96,.38,'y',12);
    cyl(g, rubber, s*6,2.85,-17.4, .48,.12,'y',6);
  }
}

function sprocket(g, { width }, i) {
  const x = -width/2 + 1.75;
  const drive = group(g, 'Drive' + i, x,-driveRadius,14);
  cyl(drive, steel, 0,0,0, driveRadius-.28,1.14,'x',40);
  for (let j = 0; j < 16; j++) {
    const a = tau*j/16, c = Math.cos(a), s = Math.sin(a);
    box(drive, brass, 0,(driveRadius+.49)*c,(driveRadius+.49)*s, .91,1.7,.87, 0,a);
  }
  // The end of the drive shaft is exposed on the left cheek.
  const end = -7.1-x;
  cyl(drive, aluminium, end,0,0, 8,.8,'x',24);
  cyl(drive, steel, end-.5,0,0, 3,.33,'x',12);
  cyl(drive, rubber, end-.7,0,0, 1.4,.15,'x',6);
  box(drive, gold, end-.44,5.6,0, .16,4,1.2);
}

function peeling(g, { width, height }, i) {
  const w = width - 3.1;
  // The film folds back at the window and runs over the top of the bridge
  // into a pair of counter-rotating straight gears at the reel end.
  const start = height + .15;
  const ribbon = (a, b, c, d) => {
    const angle = -Math.atan2(d-b, c-a);
    box(g, film, .5,(b+d)/2,(a+c)/2, w,.065,Math.hypot(c-a,d-b), 0,angle);
  };
  ribbon(5,start,23,start);
  ribbon(5,start,21,5.1);
  ribbon(21,5.1,92,5.1);
  ribbon(92,5.1,106,7.8);
  for (const z of [21,66]) {
    cyl(g, silver, 0,4.12,z, .94,13.6,'x',16);
    for (const s of sides) box(g, red, s*6.65,3.52,z, 1.3,3.56,3.2, .34);
  }
  for (const s of sides) {
    const wheel = group(g, (s > 0 ? 'UpperPeel' : 'LowerPeel') + i, 0,5.1+s*peelRadius,85);
    cyl(wheel, brass, 0,0,0, 1.99,10.85,'x',20);
    for (let j = 0; j < 14; j++) {
      const a = tau*j/14 + (s > 0 ? pi/14 : 0);
      box(wheel, gold, 0,2.07*Math.cos(a),2.07*Math.sin(a), 10.8,.46,.5, 0,a);
    }
    cyl(wheel, silver, 0,0,0, .75,14.95,'x',12);
    box(g, black, s*6.52,4,85, 1.7,9,9.6, .73);
  }
}

function housing(g, { width }, i) {
  // The slot blade is just outside the 20 mm front extrusion. Hook over the
  // extrusion, then drop the latch and the board against its contacts.
  box(g, black, 0,-15,38, 14.5,26,82, 1.17);
  box(g, black, 0,-31.7,31, 14.6,6.6,37, .6);
  box(g, red, 0,-41,17.5, 13.8,18,6.8, .65);
  box(g, black, 0,-50,19.7, 13.8,4.8,11.2, .57);
  box(g, pcb, 0,-42.4,49, 13.6,22,1.5, 0,-.6);
  box(g, red, 0,-38.8,56, 14.5,28,10, 1.15,-.6);
  box(g, black, 0,-57.4,64, 13,12,6, .58,-.45);
  box(g, red, 0,-12.6,71, 14.9,23,67, 1.16);
  box(g, black, 0,-4.64,100, 14.6,8.4,12, .8);
  box(g, black, 0,-1.6,54, 14.7,2.6,91);
  box(g, steel, 0,-.2,90, width+.12,.36,32);
  box(g, i < 3 ? white : carrier, 0,.08,90, width,.19,32);
  for (const s of sides) {
    // Screw bosses, vents and motor end plate.
    for (const z of [2,34,64,96]) {
      cyl(g, steel, s*7.32,-14,z, 1.82,.49,'x',12);
      cyl(g, rubber, s*7.58,-14,z, .99,.19,'x',6);
    }
    for (let j=0; j<5; j++) box(g, rubber, s*7.47,-13,72+3.5*j, .12,9,1.65, 0,-.32);
    box(g, black, s*6.9,.55,60, 1.2,2.6,83);
  }
  // Embossed motor cover, forward/reverse buttons and indexing indicator.
  box(g, red, 0,1.1,49.8, 14.65,4.34,55.5, .82);
  box(g, black, 0,3.28,41, 13.25,.62,32, .49);
  label(g, white, 'OPULO', 0,3.63,30, 9.8,2.15, -pi/2);
  label(g, white, width + ' mm', 0,3.63,36.5, 8.3,1.8, -pi/2);
  for (const s of sides) {
    cyl(g, aluminium, s*3.29,3.8,45, 2.46,.56,'y',16);
    box(g, white, s*3.29,4.1,45, 2.42,.08,.45);
  }
  box(g, white, 3.29,4.1,45, .45,.08,2.42);
  const led = finish('Feed ' + i + ' LEDs', 0x187663, .08, .25);
  box(g, led, 0,3.77,52, 9.7,.5,1.88, .18);
  for (const s of sides) {
    cyl(g, steel, s*4.65,3.43,71, 1.52,.45,'y',12);
    cyl(g, rubber, s*4.65,3.68,71, .74,.08,'y',6);
  }
}

export function feeders(base) {
  const bank = group(base, 'PulseFeeder', 0,height(stripZ),worldZ(pickY));
  lanes.forEach((lane, i) => {
    const g = group(bank, 'Slot' + lane.slot, worldX(lane.x));
    housing(g,lane,i);
    window(g,lane,i);
    carrierTape(g,lane,i);
    sprocket(g,lane,i);
    peeling(g,lane,i);
  });
}
