import { clamp } from '../../../engine/mechanics/mechanics.js';
import { panel } from './routes.js';

// Sheet positions are measured from the centre of optical travel. The
// honeycomb extends farther behind the tool than it does in front of it.
function onPanel([x, y], blank, centreZ) {
  const w = (panel.side - blank.length) / 2, h = (panel.side - blank.width) / 2;
  const mid = panel.z - centreZ;
  return [clamp(x, -w, w), clamp(y, mid - h, mid + h)];
}

// Collision boundary of two outlines = a rectangle with rounded corners.
// Either the rectangular half-extents or the combined radius can be zero.
function separation([x,y], a, [u,v], b) {
  const w = ((a.round ? 0 : a.length) + (b.round ? 0 : b.length)) / 2;
  const h = ((a.round ? 0 : a.width) + (b.round ? 0 : b.width)) / 2;
  const r = ((a.round ? a.length : 0) + (b.round ? b.length : 0)) / 2;
  const dx = x-u, dy = y-v;
  const i = dx-clamp(dx,-w,w), j = dy-clamp(dy,-h,h);
  const d = Math.hypot(i,j);
  if (d > 0) return d < r-1e-7 ? [i*(r/d-1), j*(r/d-1)] : null;
  const px = w+r-Math.abs(dx), py = h+r-Math.abs(dy);
  if (Math.min(px,py) < 1e-7) return null;
  return px < py ? [Math.sign(dx || 1)*px,0] : [0,Math.sign(dy || 1)*py];
}

export function place(point, blank, others, centreZ) {
  let p = onPanel(point, blank, centreZ);
  for (let k=0; k<6; k++) {
    let clear = true;
    for (const other of others) {
      const gap = separation(p, blank, other.position, other.blank);
      if (!gap) continue;
      p = onPanel([p[0]+gap[0],p[1]+gap[1]], blank, centreZ);
      clear = false;
    }
    if (clear) return p;
  }
}

// Try the centre first, then nearby tangencies and the remaining corners.
// A 190 mm mat can clear the centre but still overlap a centred second mat.
export function vacant(blank, others, centreZ) {
  const positions = [[0,0], ...[-1,1].flatMap(x => [-1,0,1].map(y=>[x*panel.side,y*panel.side])),
    [0,-panel.side], [0,panel.side]];
  for (const { position:[x,y], blank:b } of others) {
    const w = (blank.length+b.length)/2, h = (blank.width+b.width)/2;
    positions.push([x-w,0],[x+w,0],[0,y-h],[0,y+h]);
  }
  return positions.map(p=>place(p,blank,others,centreZ)).filter(Boolean)
    .sort(([x,y],[u,v])=>x*x+y*y-u*u-v*v)[0];
}

// A long segment can cross a sheet even when both ends are in air.
export function touches({x,y,u,v}, {length,width,round}) {
  const dx=u-x, dy=v-y;
  if (round) {
    const t=clamp(-(x*dx+y*dy)/(dx*dx+dy*dy || 1),0,1);
    return Math.hypot(x+t*dx,y+t*dy)<=length/2;
  }
  return Math.min(x,u)<=length/2 && Math.max(x,u)>=-length/2 &&
    Math.min(y,v)<=width/2 && Math.max(y,v)>=-width/2 &&
    Math.abs(x*dy-y*dx)*2<=length*Math.abs(dy)+width*Math.abs(dx);
}
