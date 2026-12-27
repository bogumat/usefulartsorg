// Fixed hardware, in millimetres. +Z is the front of the machine.
import * as T from 'three';
import { box, cyl, group, label, pi, put, tau, wire } from '../../../tools/model-kit/model-kit.mjs';
import { camera, worldX, worldZ } from '../simulation/layout.js';
import { aluminium, black, gold, plate, red, rubber, silver, steel, white } from './materials.mjs';

const sides = [-1, 1];
const polygon = points => new T.Shape(points.map(([x,y]) => new T.Vector2(x,y)));

function hole(shape, x, y, radius, segments = 10) {
  const loop = new T.Path();
  for (let i = 0; i < segments; i++) {
    const a = tau * i / segments;
    // Snap before triangulating so repeated rows stay exactly collinear.
    const u = Math.fround(x + radius * Math.cos(a)), v = Math.fround(y + radius * Math.sin(a));
    if (i === 0) loop.moveTo(u,v);
    else loop.lineTo(u,v);
  }
  shape.holes.push(loop);
}

// Side elevations use (Z,Y), horizontal sections (X,Z), end views (X,Y).
function section(g, mat, shape, x,y,z, depth, axis, bevel = 0) {
  const geometry = new T.ExtrudeGeometry(shape, {
    depth: depth - 2*bevel, curveSegments: 5, bevelEnabled: bevel > 0,
    bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel,
  });
  geometry.translate(0, 0, bevel - depth/2);
  put(g, mat, geometry, x,y,z, axis === 'y' ? pi/2 : 0, axis === 'x' ? -pi/2 : 0);
}

function socket(g, x,y,z, radius, axis = 'y', sign = 1, mat = steel) {
  const at = t => [x + (axis === 'x' ? sign*t : 0), y + (axis === 'y' ? sign*t : 0),
    z + (axis === 'z' ? sign*t : 0)];
  cyl(g, mat, ...at(.35), radius, .8, axis, 12);
  cyl(g, rubber, ...at(.8), radius*.52, .15, axis, 6);
}

// The vertical slots in the upper two 20 mm extrusions carry the belt runs.
function vSlot(g, x,y,z, axis) {
  const outline = [];
  for (let i = 0; i < 4; i++) {
    for (let [u,v] of [[-9.4,10],[-4.2,10],[-3.2,9],[-3.2,8],[-5.6,8],
      [-5.6,7],[-3.1,4.5],[3.1,4.5],[5.6,7],[5.6,8],[3.2,8],[3.2,9],[4.2,10],[9.4,10]]) {
      for (let j = 0; j < i; j++) [u,v] = [v,-u];
      outline.push([u,v]);
    }
  }
  const profile = polygon(outline);
  hole(profile, 0,0, 2.15, 12);
  section(g, aluminium, profile, x,y,z, 600, axis);
}

function deck(g) {
  const cx = worldX(camera.x), cz = worldZ(camera.y);
  // Staging plate at the front, two narrower build plates to the rear.
  for (const [front, depth] of [[135,120],[15,75],[-60,75]]) {
    const a = front - depth + .18, b = front - .18;
    const sheet = polygon([[-295,a],[295,a],[300,a+5],[300,b-5],
      [295,b],[-295,b],[-300,b-5],[-300,a+5]]);
    if (depth === 120) hole(sheet, cx,cz, 30, 48);
    // Tapped M4 grid. Stagger alternate rows and leave the optics opening clear.
    for (let row = 1; row < depth/15; row++) {
      const z = front - row*15;
      for (let x = row % 2 ? -285 : -270; x <= 285; x += 30) {
        if (Math.hypot(x-cx, z-cz) < 33) continue;
        hole(sheet, x,z, 2);
      }
    }
    for (const x of [-290,290]) for (const z of [front-10, front-depth+10]) {
      hole(sheet, x,z, 2.65, 12);
      socket(g, x,62,z, 4.5, 'y', 1, aluminium);
    }
    section(g, plate, sheet, 0,60.5,0, 3, 'y');
  }
}

function feederRail(g, side) {
  const z = side * 225;
  vSlot(g, 0,29,z, 'x');
  // The 12- and 13-position blades tilt outwards beneath the extrusion.
  const blade = group(g, side === 1 ? 'FrontSlots' : 'RearSlots', 0,0,side*231);
  blade.rotation.set(-35*pi/180, side === 1 ? 0 : pi, 0, 'YXZ');
  for (const [count,start] of [[12,-12],[13,0]]) {
    const centre = (start + (count-1)/2) * 15.6;
    box(blade, black, centre,-8.5,0, count*15.6-1,9,1.6);
    box(g, red, side*centre,14.5,z, count*15.6-1,9,17);
  }
  for (let i = 0; i < 25; i++) {
    const x = (i - 12)*15.6;
    box(g, red, side*(x-4.5),14,z, 4.2,11,24);
    box(blade, black, x,4.5,0, 13.6,17,1.6);
    box(blade, red, x,5,-3, 13.3,18,4.4);
    box(blade, white, x-4.7,5.4,.87, 4,14,.12);
    box(blade, black, x-4.7,5.4,.95, 3.6,13.6,.12);
    for (let p = 0; p < 5; p++) {
      box(blade, gold, x-4.7,10.6-2.6*p,1.08, 3.05,2.1,.16);
    }
    const n = i + (side === 1 ? 1 : 26);
    label(blade, white, String(n), x+2,8.3,.96, n > 9 ? 6.4 : 3,4.2);
    if (i % 3 === 0 || i === 11) socket(blade, x+2,.5,.8, 3, 'z', 1, aluminium);
  }
  // One inside angle bracket at each front junction, two at each rear.
  for (const x of [-290,290]) for (const f of side === 1 ? [-1] : sides) {
    const angle = polygon([[0,0],[0,-18],[3,-18],[18,-3],[18,0]].map(([u,v]) => [u*f,v]));
    section(g, aluminium, angle, x,39,z+10*f, 17, 'x', .25);
    socket(g, x,38,z+20*f, 3.4, 'y', -1);
  }
}

function linearGuide(g, x) {
  vSlot(g, x,49,-5, 'z');
  vSlot(g, x,117,-5, 'z');
  const rail = polygon([[-6,0],[6,0],[6,2.3],[5,3.3],[5,4.5],[6,5.5],[6,6.5],
    [-6,6.5],[-6,5.5],[-5,4.5],[-5,3.3],[-6,2.3]]);
  section(g, steel, rail, x,127,-5, 550, 'z');
  for (const side of sides) box(g, silver, x+side*5.04,130.95,-5, .2,1.1,549.9);
  const top = polygon([[-6,-275],[6,-275],[6,275],[-6,275]]);
  for (let i = 0; i < 22; i++) {
    const z = -267.5 + i*25;
    hole(top, 0,z+5, 3, 12);
    socket(g, x,133.5,z, 2.4, 'y', 1, aluminium);
  }
  section(g, steel, top, x,134.25,-5, 1.5, 'y');
}

function transmission(g, x) {
  const idler = 313, motor = -331.5;
  // One continuous belt on vertical pulleys per side. The straight runs
  // recess into the two side slots, so they clear the bearing above.
  function loop(r) {
    const shape = new T.Shape();
    shape.absarc(0,idler,r,0,pi);
    shape.absarc(0,motor,r,pi,tau);
    return shape;
  }
  const belt = loop(7.7);
  belt.holes.push(loop(6.4));
  section(g, rubber, belt, x,117,0, 6, 'y');
  for (const z of [idler, motor]) {
    cyl(g, steel, x,117,z, 6.4,7, 'y', 18);
    for (const f of sides) cyl(g, aluminium, x,117+f*4,z, 8.2,1, 'y', 20);
    cyl(g, steel, x,117,z, 2.5,24, 'y', 12);
  }
  for (const h of [108,126]) {
    box(g, red, x,h,idler, 30,8,18, 1.5);
    cyl(g, red, x,h,idler, 8.8,8, 'y', 16);
  }
  const side = Math.sign(x);
  for (const s of sides) {
    box(g, red, x+s*12,117,idler+6, 6,11,6, 1);
    box(g, black, x+side*17,117+s*11,idler-7, 8,6,19, 1);
  }
  cyl(g, aluminium, x+side*17,117,idler-1, 3.9,31, 'y', 12);
  socket(g, x+side*17,132.5,idler-1, 3.8);
  socket(g, x,130,idler, 3.6, 'y', 1, aluminium);
  socket(g, x-side*12,117,idler+9, 2.5, 'z', 1, aluminium);

  // Rear Y stepper with clipped corners, two end bells and a top mount.
  const casing = polygon([[-16,-21],[16,-21],[21,-16],[21,16],[16,21],
    [-16,21],[-21,16],[-21,-16]]);
  section(g, black, casing, x,82,motor, 27, 'y', .35);
  for (const f of sides) section(g, aluminium, casing, x,82+f*17,motor, 7, 'y', .4);
  section(g, black, casing, x,105.5,motor, 6, 'y', .4);
  for (const s of sides) for (const t of sides) socket(g, x+15.5*s,108.5,motor+15.5*t, 3);
  cyl(g, steel, x,110,motor, 11,3);
  cyl(g, aluminium, x,124,motor, 6,5);
  socket(g, x,128.8,motor, 2.5);
  box(g, white, x-side*21.5,70,motor, 4,7,15, .6);
  wire(g, rubber, [[x-side*23,70,motor],[x-side*29,65,-315],[x-side*20,48,-261],
    [x-side*10,49,-184],[x-side*12,49,18]], 2.4, 20);
}

function legs(g, x) {
  // Front upright, hand opening, foot and socket for the pivoting tensioner.
  const front = polygon([[236,-27],[304,-27],[304,129],[300,132],[275,132],
    [275,105],[281,93],[288,84],[288,59],[237,39]]);
  front.holes.push(polygon([[243,-20],[297,-20],[297,36],[248,23]]));
  section(g, black, front, x,0,0, 23, 'x', .65);
  const rear = polygon([[-316,-27],[-266,-27],[-258,-14],[-283,37],
    [-283,102],[-276,108],[-276,129],[-305,129],[-316,108]]);
  rear.holes.push(polygon([[-307,-18],[-272,-18],[-272,-12],[-296,30],[-307,30]]));
  section(g, black, rear, x,0,0, 24, 'x', .65);
  for (const z of [247,293,-274,-305]) cyl(g, rubber, x,-29,z, 8,4, 'y', 16);
  for (const z of [284,-291]) {
    socket(g, x, z > 0 ? 132 : 129, z, 4, 'y', 1, aluminium);
    for (const h of [49,117]) {
      const s = Math.sign(x);
      socket(g, x+12*s,h,z, 3.9, 'x', s, aluminium);
    }
  }
  cyl(g, rubber, x,29,304.7, 5,.25, 'z', 16);
  socket(g, x,29,304.8, 3.5, 'z', 1, aluminium);
}

function controller(g) {
  // The pump and controller enclosure is hung outboard of the left Y rail.
  box(g, black, -334,12,45, 68,76,218, 4);
  box(g, rubber, -368,12,45, 1,71,212, .35);
  box(g, black, -370,12,45, 4,73,214, 1.5);
  label(g, plate, 'LumenPnP v4', -372.15,-8,103, 76,9, 0,-pi/2);
  for (let i = 0; i < 9; i++) box(g, rubber, -372.05,15,-43+6*i, .2,28,3);
  for (const z of [-51,141]) for (const y of [-15,39]) {
    socket(g,-372,y,z, 2.3,'x',-1,aluminium);
  }
  box(g, rubber, -350,14,154, 14,28,2, .7);
  for (const y of [8,20]) {
    cyl(g, white, -350,y,156, 4.8,4,'z',16);
    cyl(g, rubber, -350,y,158.1, 2,.25,'z',12);
  }
  box(g, rubber, -350,40,154, 26,16,2, .7);
  for (const z of [-225,225]) {
    wire(g, rubber, [[-191,9,z],[-230,11,z],[-273,15,z],[-278,28,z],
      [-278,47,z*.88],[-284,49,z*.61],[-301,44,z*.26]], 2.6, 24);
    box(g, black, -241,15,z, 13,8,17, 1.5);
  }
  wire(g, rubber, [[278,49,18],[265,53,33],[170,54,45],[-120,54,45],[-273,50,42],
    [-298,38,38],[-306,34,38]], 2.6, 24);
  for (const x of [-120,90]) box(g, black, x,54,45, 12,10,15, 1);
}

export function frame(base) {
  deck(base);
  for (const side of sides) {
    const x = side*290;
    feederRail(base, side);
    linearGuide(base, x);
    legs(base, x);
    transmission(base, x);
  }
  controller(base);
}
