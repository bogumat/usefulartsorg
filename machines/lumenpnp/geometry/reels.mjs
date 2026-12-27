// Eight 7-inch supply reels in a compact tabletop holder. Coordinates in mm.
import * as T from 'three';
import { batches, box, cyl, finish, group, label, pi, put, tau } from '../../../tools/model-kit/model-kit.mjs';
import { aluminium, black, red, rubber, silver, steel, white } from './materials.mjs';
import { worldX } from '../simulation/layout.js';
import { lanes, reelCentre, reelRadius } from '../simulation/pulse.js';

const sides = [-1, 1];
const ivory = finish('Reel polystyrene', 0xe3e5e5, .03, .39);
const dark = finish('Black carrier tape', 0x414853, .08, .37);
const paper = finish('Paper windings', 0xc8b99c, .03, .6);
const liner = finish('Sealed carrier', 0x8996a3, .28, .28);
const guide = { y: 84, z: 310, radius: 10 };

// Extrude a side profile in the (Z, Y) plane along the spindle axis.
function section(g, material, profile, x,y,z, thickness) {
  const shape = new T.ExtrudeGeometry(profile, { depth: thickness, bevelEnabled: false });
  put(g, material, shape, x+thickness/2,y,z, 0,-pi/2);
}

function polygon(points) {
  return new T.Shape(points.map(([z,y]) => new T.Vector2(z,y)));
}

function circle(radius, sides = 72) {
  return polygon(Array.from({ length: sides }, (_, i) =>
    [radius*Math.sin(i*tau/sides),radius*Math.cos(i*tau/sides)]));
}

function stand(g) {
  const x = worldX((lanes[0].x + lanes.at(-1).x)/2);
  const half = (lanes.at(-1).x - lanes[0].x)/2 + 17;
  const { y, z } = reelCentre;
  const upright = polygon([[-42,-26],[42,-26],[42,-13],[11,y+4],[6,y+10],[-6,y+10],[-11,y+4],[-42,-13]]);
  upright.holes.push(polygon([[-26,-9],[26,-9],[4,46],[-4,46]]));
  for (const side of sides) {
    const end = group(g, side < 0 ? 'RackLeft' : 'RackRight', x+side*half);
    box(end, aluminium, 0,-19,428, 12,16,256, 1.3);
    for (const b of [315,541]) cyl(end, rubber, 0,-29,b, 6,4,'y',12);
    section(end, black, upright, 0,0,z, 9);
    section(end, black, polygon([[300,-19],[300,87],[306,94],[315,94],
      [320,89],[320,14],[343,-11],[343,-19]]), 0,0,0, 9);
    for (const [h,b] of [[y,z],[guide.y,guide.z],[-19,310],[-19,423],[-19,493],[-19,546]]) {
      const r = h === y ? 9 : 5;
      cyl(end, h > 0 ? red : steel, side*6,h,b, r,3,'x',20);
      cyl(end, silver, side*7.6,h,b, r*.63,.5,'x',16);
      cyl(end, rubber, side*7.9,h,b, r*.35,.2,'x',6);
    }
  }
  const bars = group(g, 'RackBars', x);
  cyl(bars, steel, 0,y,z, 6,2*half,'x',24);
  cyl(bars, silver, 0,guide.y,guide.z, 3,2*half,'x',20);
  for (const b of [310,546]) box(bars, aluminium, 0,-19,b, 2*half,16,16);
  const tags = group(g, 'RackLabels');
  for (const lane of lanes) {
    const cx = worldX(lane.x);
    box(tags, black, cx,-19,554.2, 14,12,.6);
    label(tags, white, String(lane.slot), cx,-19,554.6, 8,6);
  }
}

// Each flange has six tapered viewing windows and a coloured edge index.
function flange() {
  const face = circle(89);
  face.holes.push(circle(6.5,24));
  for (let j = 0; j < 6; j++) {
    const turn = (j+.5)*tau/6, c = Math.cos(turn), s = Math.sin(turn);
    const window = [[-7,36],[-11,38],[-28,68],[-28,71],[-25,74],[-13,77],[0,78],
      [13,77],[25,74],[28,71],[28,68],[11,38],[7,36]];
    face.holes.push(polygon(window.map(([z,y]) => [z*c+y*s,y*c-z*s])));
  }
  return face;
}

// The cover film shows the pocket impressions and the sprocket row.
function stamp(g, lane, y,z, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  for (let d = 0; d < lane.pitch; d += 4) {
    put(g, rubber, new T.CircleGeometry(.75,8), 1.75-lane.width/2,y-d*s,z+d*c, angle-pi/2);
  }
  put(g, dark, new T.PlaneGeometry(lane.length+.55,lane.depth+.4), .5,y-2*s,z+2*c, angle-pi/2);
}

function spool(rack, lane, i, profile) {
  const { width, x } = lane;
  const g = group(rack, 'Reel'+i, worldX(x),reelCentre.y,reelCentre.z);
  const plastic = i === 3 ? black : ivory;
  const tape = lane.paper ? paper : dark;
  cyl(g, tape, 0,0,0, reelRadius,width,'x',96);
  cyl(g, liner, .5,0,0, reelRadius+.06,width-3,'x',96);
  const count = Math.round(tau*reelRadius/lane.pitch);
  for (let j = 0; j < count; j++) {
    const a = j*tau/count, r = reelRadius+.13;
    stamp(g, lane, r*Math.cos(a),r*Math.sin(a),a);
  }
  cyl(g, plastic, 0,0,0, 30,width+.8,'x',40);
  for (const s of sides) {
    const edge = s*(width/2+1.4);
    section(g, plastic, profile, s*(width/2+.9),0,0, 1);
    // Concentric winding seams, visible between the spokes.
    for (let r = 36; r < reelRadius; r += 6) {
      put(g, lane.paper ? white : black, new T.RingGeometry(r,r+.65,48), s*(width/2+.04),0,0, 0,s*pi/2);
    }
    put(g, steel, new T.RingGeometry(6.3,10,24), edge+s*.1,0,0, 0,s*pi/2);
    box(g, red, edge+s*.08,79,0, .2,19,11);
    box(g, red, edge-s*.5,89,0, 1.13,.3,11);
    box(g, black, edge+s*.1,66,0, .25,2,11);
    box(g, black, edge+s*.1,62,0, .25,3,11);
  }
  // Lot stickers on the two outboard faces.
  if (i === 0 || i === lanes.length-1) {
    const s = i === 0 ? -1 : 1, edge = s*(width/2+1.55);
    box(g, white, edge,19,0, .25,13,34);
    label(g, black, lane.code, edge+s*.14,20,0, 25,5.8, 0,s*pi/2);
    box(g, red, edge+s*.14,15,0, .1,1,25);
    for (let k = 0; k < 15; k++) box(g, black, edge,37+k*1.45,0, .22,k%3 ? .58 : 1,12);
  }
  // Bake the starting phase so every animated pivot starts at zero.
  const phase = [.44,-.29,.68,.13,-.48,.26,-.17,.35][i];
  for (const pieces of batches.get(g).values()) for (const piece of pieces) piece.rotateX(phase);
}

// The straight run is an internal common tangent to the wound tape and
// the underside of a guide shoe. Its local -Z points towards the feeder.
function supply(rack, lane, i) {
  const { width, pitch } = lane, x = worldX(lane.x);
  const { y, z, radius } = guide;
  const dy = y-reelCentre.y, dz = reelCentre.z-z;
  const angle = Math.asin((reelRadius+radius)/Math.hypot(dy,dz)) - Math.atan2(dy,dz);
  const length = dz*Math.cos(angle)-dy*Math.sin(angle);
  const carrier = lane.paper ? white : dark;
  const guideRoller = group(rack, 'Guide'+i, x);
  cyl(guideRoller, steel, 0,y,z, radius-.3,width+1,'x',24);
  for (const s of sides) cyl(guideRoller, black, s*(width/2+1),y,z, radius+1,1,'x',24);
  box(guideRoller, carrier, 0,y-radius,305, width,.6,10);
  box(guideRoller, carrier, 0,y-radius*Math.cos(angle/2)**2,z+radius*Math.sin(angle)/2,
    width,.6,2*radius*Math.sin(angle/2), 0,-angle/2);
  const run = group(rack, 'Tangent'+i, x,y-radius*Math.cos(angle),z+radius*Math.sin(angle));
  run.rotation.x = -angle;
  box(run, carrier, 0,0,length/2, width,.6,length);
  box(run, liner, .5,.31,length/2, width-3,.06,length);
  const marks = group(run, 'Supply'+i);
  for (let d = pitch; d < length; d += pitch) stamp(marks, lane, .37,d,0);
}

export function reels(base) {
  const rack = group(base, 'ReelRack');
  stand(rack);
  const profile = flange();
  lanes.forEach((lane, i) => {
    spool(rack, lane, i, profile);
    supply(rack, lane, i);
  });
}
