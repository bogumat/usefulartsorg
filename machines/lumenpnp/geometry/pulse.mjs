// Pulse 12 is a second, independently populated practice board. Dimensions in mm.
import * as T from 'three';
import { box, cyl, finish, group, label, pi, put } from '../../../tools/model-kit/model-kit.mjs';
import { black, gold, red, rubber, silver, steel, white } from './materials.mjs';
import { boardZ, height, stripZ, worldX, worldZ } from '../simulation/layout.js';
import { pulseBoard, pulsePlacements, pulsePockets, packageType } from '../simulation/pulse.js';
import { circuitBoard } from './kicad.mjs';

const amber = finish('Amber lens', 0xff9519, .04, .22);
const ceramic = finish('Capacitor ceramic', 0xc49a66, .07, .45);
const sides = [-1, 1];

// Bent, flat leads expose the solder faces when the camera looks up.
function gullWing(g, x, side, bodyEdge, reach, halfHeight, width) {
  const path = [
    [bodyEdge-.15,halfHeight], [bodyEdge+.06,halfHeight], [reach-.55,0],
    [reach,0], [reach,.12], [reach-.45,.12], [bodyEdge+.16,halfHeight+.12],
    [bodyEdge-.15,halfHeight+.12],
  ];
  const shape = new T.Shape(path.map(([z,y]) => new T.Vector2(z*side,y)));
  const lead = new T.ExtrudeGeometry(shape, { bevelEnabled: false, depth: width });
  put(g, silver, lead, x+width/2, 0, 0, 0, -pi/2);
}

function component(g, type) {
  switch (packageType(type)) {
    case 'resistor':
      box(g, white, 0,.225,0, 1.4,.37,.77);
      box(g, rubber, 0,.445,0, 1.13,.11,.78);
      for (const s of sides) box(g, silver, s*.665,.25,0, .27,.5,.8, .035);
      break;
    case 'led':
      box(g, white, 0,.29,0, 2,.42,1.25, .06);
      box(g, amber, 0,.58,0, 1.38,.2,1.14, .12);
      box(g, gold, 0,.68,0, .38,.04,.38);
      for (const s of sides) box(g, silver, s*.73,.065,0, .54,.13,1.2);
      box(g, black, -.81,.505,0, .12,.03,1);
      box(g, black, -.24,.07,0, .12,.03,.8);
      break;
    case 'capacitor':
      box(g, ceramic, 0,.625,0, 1.62,1.2,1.22, .09);
      for (const s of sides) box(g, silver, s*.835,.625,0, .33,1.25,1.25, .06);
      break;
    case 'diode':
      box(g, black, 0,.67,0, 2.7,1.12,1.8, .12);
      box(g, white, -.87,1.23,0, .35,.04,1.58);
      for (const s of sides) {
        box(g, silver, s*1.51,.09,0, .68,.18,.82);
        box(g, silver, s*1.35,.31,0, .21,.45,.82);
      }
      break;
    case 'transistor':
      box(g, black, 0,.61,0, 2.9,.94,1.32, .09);
      for (const x of [-.95,.95]) gullWing(g, x, 1, .66, 1.4, .48, .41);
      gullWing(g, 0, -1, .66, 1.4, .48, .41);
      cyl(g, rubber, -1,1.08,.32, .14,.04,'y',10);
      break;
    case 'ic':
      box(g, black, 0,.935,0, 4.9,1.59,3.9, .18);
      for (const s of sides) for (let pin = 0; pin < 4; pin++) {
        gullWing(g, (pin-1.5)*1.27, s, 1.95, 3, .78, .43);
      }
      cyl(g, rubber, -1.74,1.73,1.22, .29,.04,'y',14);
      cyl(g, rubber, 0,.14,0, .56,.02,'y',16);
      label(g, steel, '555', 0,1.75,0, 2.2,.86, -pi/2);
      break;
  }
}

function screw(g, x,y,z) {
  cyl(g, steel, x,y+.42,z, 3.1,.84,'y',16);
  cyl(g, rubber, x,y+.85,z, 1.55,.06,'y',6);
}

function fixtures(g) {
  // Two fixed rear supports and a longer front clamp. The screws register
  // to the holes in the actual deck, including the stagger between plates.
  for (const [holeX,holeZ] of [[-135,-75],[-105,-75],[-135,30]]) {
    const x = holeX-worldX(pulseBoard.x), z = holeZ-worldZ(pulseBoard.y);
    const side = Math.sign(z), edge = side*pulseBoard.depth/2;
    box(g, black, x,-6.7,(edge+z)/2, 18,6.6,Math.abs(z-edge)+14, 1.1);
    box(g, black, x,-2.65,edge-side*1.8, 15,2,10, .37);
    box(g, black, x,-1.35,edge+side*1.75, 15,5,3.5, .52);
    if (side > 0) {
      box(g, steel, x,-2.95,edge+10, 6,.9,13, .4);
      for (let i = 0; i < 7; i++) cyl(g, silver, x,-2.1,edge+5+i*1.4, 1.63,.63,'z',12);
    }
    cyl(g, steel, x,-3.1,z, 5.5,.6,'y',20);
    cyl(g, red, x,-1,z, 5,3.6,'y',12);
    screw(g,x,.8,z);
  }
}

export function pulse(base) {
  const board = group(base, 'PulseBoard', worldX(pulseBoard.x),height(boardZ),worldZ(pulseBoard.y));
  circuitBoard(board);
  fixtures(board);
  pulsePlacements.forEach(({ type,ref }, i) => {
    const { x,y,offset } = pulsePockets[i];
    component(group(base, 'Pulse' + ref, worldX(x),height(stripZ),worldZ(y) + offset), type);
  });
}
