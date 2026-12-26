// Pulse 12 is a second, independently populated practice board. Dimensions in mm.
import * as T from 'three';
import { box, cyl, finish, group, label, pi, put, tau } from '../../../tools/model-kit/model-kit.mjs';
import { black, gold, red, rubber, silver, steel, white } from './materials.mjs';
import { boardZ, height, stripZ, worldX, worldZ } from '../simulation/layout.js';
import { pulseBoard, pulsePlacements, pulsePockets, pulseFiducials, lanes } from '../simulation/pulse.js';

const mask = finish('Blue solder mask', 0x124895, .21, .31);
const copper = finish('Blue masked copper', 0x226eb6, .29, .33);
const substrate = finish('Laminate', 0xbfaa76, .08, .51);
const amber = finish('Amber lens', 0xff9519, .04, .22);
const ceramic = finish('Capacitor ceramic', 0xc49a66, .07, .45);
const carrier = finish('Embossed carrier', 0x373b45, .12, .39);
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
  switch (type) {
    case 'resistor':
      box(g, white, 0,.225,0, 1.4,.37,.77);
      box(g, rubber, 0,.445,0, 1.13,.11,.78);
      for (const s of sides) box(g, silver, s*.665,.25,0, .27,.5,.8, .035);
      break;
    case 'led':
      box(g, white, 0,.29,0, 2,.42,1.25, .06);
      box(g, amber, 0,.63,0, 1.38,.3,1.14, .12);
      box(g, gold, 0,.78,0, .38,.04,.38);
      for (const s of sides) box(g, silver, s*.73,.065,0, .54,.13,1.2);
      box(g, black, -.81,.505,0, .12,.03,1);
      box(g, black, -.24,.07,0, .12,.03,.8);
      break;
    case 'capacitor':
      box(g, ceramic, 0,.55,0, 1.62,1.05,1.22, .09);
      for (const s of sides) box(g, silver, s*.835,.55,0, .33,1.1,1.25, .06);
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
      label(g, steel, 'P12', 0,1.75,0, 2.2,.86, -pi/2);
      break;
  }
}

// A footprint and its part use the same local X/Z axes. Positive machine
// rotation turns local +X towards the back of the board (world -Z).
function path(g, mat, points, width, y = -.05) {
  for (let i = 1; i < points.length; i++) {
    const [x,z] = points[i-1], [u,v] = points[i];
    box(g, mat, (x+u)/2,y,(z+v)/2, Math.hypot(u-x,v-z)+width*.35,.03,width,
      0, 0,Math.atan2(z-v,u-x));
  }
}

function via(g, x,z) {
  cyl(g, gold, x,-.036,z, .32,.05,'y',10);
  cyl(g, rubber, x,-.01,z, .16,.022,'y',10);
}

function footprint(g, p) {
  const x = p.x - pulseBoard.x, z = pulseBoard.y - p.y;
  const a = p.angle*pi/180, c = Math.cos(a), s = Math.sin(a);
  const at = (u,v) => [x+u*c+v*s, z-u*s+v*c];
  function pad(u,v, width,depth, mat = gold) {
    const [px,pz] = at(u,v);
    box(g, mat, px,-.035,pz, width,.07,depth, 0, 0,a);
  }
  function pin(u,v, width,depth, dx,dz) {
    pad(u,v, width,depth);
    path(g, copper, [at(u,v),at(u+dx,v+dz)], .28);
    via(g, ...at(u+dx,v+dz));
  }
  if (p.type === 'ic') {
    for (const side of sides) for (let i = 0; i < 4; ++i) {
      const u = (i-1.5)*1.27;
      pin(u,side*2.63, .64,1.5, 0,side*1.65);
    }
    pad(-2.92,2.61, .52,.52, white);
    for (const side of sides) pad(side*2.63,0, .17,3.5, white);
  } else if (p.type === 'transistor') {
    pin(0,-1.12, 1,1.1, 0,-2.3);
    for (const side of sides) pin(.95*side,1.12, 1,1.1, 0,2.3);
  } else if (p.type === 'led' || p.type === 'resistor') {
    // Each pair lies on a common radius. The negative local Z direction
    // points towards the outside of the dial for all twelve angles.
    if (p.type === 'led') {
      pin(-.98,0, 1,1.48, 0,-1.92);
      pad(.98,0, 1,1.48);
      pad(-1.93,0, .28,2.28, white);
      path(g, copper, [at(.98,0),at(.98,2),at(-.78,3.76),at(-.78,6.5)], .32);
    } else {
      pin(.78,0, .83,.98, 0,2);
      pad(-.78,0, .83,.98);
    }
  } else if (p.type === 'diode') {
    for (const side of sides) pin(side*1.56,0, 1.16,1.25, side*2,0);
    pad(-2.57,0, .28,2.1, white);
  } else {
    for (const side of sides) pin(side*.96,0, .98,1.48, side*1.5,0);
  }
  const name = p.ref;
  const [tx,tz] = p.type === 'led' ? at(0,-4.22)
    : p.type === 'resistor' ? at(2.9,-.65)
    : p.type === 'diode' ? [x + 1.63*Math.sign(x), z-4.91]
    : [x, z - (p.type === 'ic' ? 4.31 : 3.9)];
  label(g, white, name, tx,-.009,tz, name.length*.78,1.03, -pi/2);
}

function disc(g, x,z, inner,outer, mat, y = -.014) {
  put(g, mat, new T.RingGeometry(inner,outer,outer > 6 ? 96 : 16), x,y,z, -pi/2);
}

function circuitBoard(g) {
  const w = pulseBoard.width/2, d = pulseBoard.depth/2;
  const edge = inset => {
    const u = w-inset, v = d-inset;
    return [[-u+3,-v],[u-3,-v],[u,-v+3],[u,v-3],[u-3,v],[-u+3,v],[-u,v-3],[-u,-v+3],[-u+3,-v]];
  };
  const outline = new T.Shape(edge(0).map(([x,z]) => new T.Vector2(x,z)));
  // Two 0.1-inch header rows with through-plated annuli.
  for (const side of sides) for (let i = -7; i <= 7; i++) {
    const x = side*40, z = 2.54*i;
    const drill = new T.Path();
    drill.absarc(x,z,.48,0,tau);
    outline.holes.push(drill);
    disc(g, x,z, .48,.94, gold);
    put(g, gold, new T.RingGeometry(.48,.94,16), x,-1.68,z, pi/2);
    const tx = side*37.6;
    path(g, copper, [[x,z],[tx,z],[tx-side*1.1,z-Math.sign(i)*1.1]], .27);
  }
  put(g, substrate, new T.ExtrudeGeometry(outline, { bevelEnabled:false, depth:1.56, curveSegments:6 }),
    0,-.08,0, pi/2);
  put(g, mask, new T.ShapeGeometry(outline,6), 0,-.06,0, -pi/2);
  put(g, mask, new T.ShapeGeometry(outline,6), 0,-1.66,0, pi/2);
  path(g, white, edge(1.2), .17,-.023);

  for (const fiducial of pulseFiducials) {
    const x = fiducial.x - pulseBoard.x, z = pulseBoard.y - fiducial.y;
    cyl(g, rubber, x,-.035,z, 1.68,.06,'y',24);
    cyl(g, gold, x,-.014,z, .58,.028,'y',20);
    disc(g, x,z, 1.93,2.12, white);
  }
  // Dial markings and the perimeter return trace.
  disc(g, 0,0, 27.73,28.06, copper,-.034);
  disc(g, 0,0, 15.6,15.77, white);
  for (let i = 0; i < 60; i++) {
    const a = tau*i/60;
    const tick = r => [r*Math.sin(a),-r*Math.cos(a)];
    const major = i%5 === 0;
    path(g, major ? gold : white, [tick(major ? 24.4 : 24.45),tick(major ? 22.8 : 23.9)],
      major ? .44 : .18,-.021);
  }
  for (const side of sides) {
    for (let i = 0; i < 4; i++) {
      const x = side*(24+i*2.54);
      for (const back of sides) {
        box(g, gold, x,-.03,back*26, 1.47,.06,3);
        path(g, copper, [[x,back*26],[x,back*22],[x-side*2,back*20]], .27);
      }
    }
    for (const end of sides) for (let i = 0; i < 3; i++) {
      path(g, copper, [[side*(4.1+1.27*i),end*2],[side*(4.1+1.27*i),end*(5+.55*i)],
        [side*(11.1+1.27*i),end*(12+.55*i)],[side*(11.1+1.27*i),end*(13+.55*i)]], .24);
    }
  }
  label(g, white, 'PULSE', -2,-.012,-32.8, 12.7,2.9, -pi/2);
  label(g, gold, '12', 8,-.012,-32.8, 4.4,2.9, -pi/2);
  path(g, gold, [[-20,-32.7],[-17.4,-32.7],[-16.2,-34.7],[-14.9,-30.9],
    [-13.9,-32.7],[-11,-32.7]], .45,-.022);
  label(g, white, 'USEFUL ARTS', 0,-.012,32.9, 17,1.75, -pi/2);
  label(g, white, 'REV 01', 38,-.012,-31, 8.5,1.5, -pi/2);
  for (const p of pulsePlacements) footprint(g,p);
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

function stripBank(g) {
  box(g, black, 0,-6.5,0, 84,11,101, 1.5);
  for (const z of [-45,45]) for (const x of [-33,27]) {
    cyl(g, steel, x,-.88,z, 4.1,.24,'y',18);
    screw(g,x,-.76,z);
  }
  for (const z of [-45,45]) box(g, red, -3,-.95,z, 27,.25,1.3);
  const codes = ['330R','LED','100n','FET','SOD','SOIC'];
  lanes.forEach(({x, width, length, depth, pitch}, i) => {
    const centre = worldX(x)-153;
    const edge = -width/2-.5;
    box(g, rubber, centre-.5,-.52,0, width+.8,1.04,70);
    for (const side of sides) {
      box(g, black, centre-.5+side*(width/2+1),-.28,0, 1.4,1.86,70, .17);
    }

    // The components rest on the pocket floors. Cut both the locating
    // holes and the open windows through the top of each carrier tape.
    const tape = new T.Shape();
    tape.moveTo(edge,-34);
    tape.lineTo(edge+width,-34);
    tape.lineTo(edge+width,34);
    tape.lineTo(edge,34);
    for (let z = -32; z <= 32; z += 4) {
      const sprocket = new T.Path();
      sprocket.absarc(edge+1.7,z,.75,0,tau);
      tape.holes.push(sprocket);
    }
    const u = length/2+.2, v = depth/2+.18;
    const first = pulsePockets.find(p => p.x === x);
    for (let z = worldZ(first.y)-2*pitch; z+v < 34; z += pitch) {
      if (z-v <= -34) continue;
      const pocket = new T.Path();
      pocket.moveTo(-u,z-v); pocket.lineTo(u,z-v);
      pocket.lineTo(u,z+v); pocket.lineTo(-u,z+v);
      tape.holes.push(pocket);
    }
    put(g, i < 3 ? white : carrier, new T.ExtrudeGeometry(tape, {
      bevelEnabled: false, depth: .32, curveSegments: 5,
    }), centre,.32,0, pi/2);
    label(g, white, codes[i], centre,-.92,38, codes[i].length*1.75,2, -pi/2);
    label(g, gold, '0' + (i+1), centre,-.92,-38, 4,2.15, -pi/2);
  });
}

export function pulse(base) {
  const board = group(base, 'PulseBoard', worldX(pulseBoard.x),height(boardZ),worldZ(pulseBoard.y));
  circuitBoard(board);
  fixtures(board);
  stripBank(group(base, 'PulseFeeder', 153,height(stripZ),0));
  pulsePlacements.forEach(({ type,ref }, i) => {
    const { x,y } = pulsePockets[i];
    component(group(base, 'Pulse' + ref, worldX(x),height(stripZ),worldZ(y)), type);
  });
}
