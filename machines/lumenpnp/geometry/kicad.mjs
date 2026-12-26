// Build-time reader for the routed two-layer Pulse 12 board. The browser
// only loads the baked model. No KiCad installation or project upload.
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { box, cyl, finish, group, label, pi, put, tau } from '../../../tools/model-kit/model-kit.mjs';
import { black, gold, rubber, white } from './materials.mjs';
import { pulseBoard } from '../simulation/pulse.js';

const mask = finish('Blue solder mask', 0x124895, .21, .31);
const copper = finish('Blue masked copper', 0x317bb9, .29, .33);
const substrate = finish('Laminate', 0xbfaa76, .08, .51);

const all = (node, key) => node.filter(child => Array.isArray(child) && child[0] === key);
const first = (node, key) => node.find(child => Array.isArray(child) && child[0] === key);
const args = (node, key) => first(node, key).slice(1);
const layer = node => first(node, 'layer')?.[1];
const rad = angle => angle * pi / 180;

// Tokenise quoted strings as one field, including parentheses in descriptions.
export function readBoard() {
  const source = readFileSync(new URL('../hardware/pulse-12/pulse-12.kicad_pcb', import.meta.url), 'utf8');
  const root = [], stack = [root];
  for (const [token] of source.matchAll(/"(?:\\.|[^"\\])*"|[()]|[^\s()"]+/g)) {
    if (token === '(') {
      const child = [];
      stack.at(-1).push(child);
      stack.push(child);
    } else if (token === ')') stack.pop();
    else if (token[0] === '"') stack.at(-1).push(JSON.parse(token));
    else stack.at(-1).push(Number.isFinite(+token) ? +token : token);
  }
  const [pcb] = root;
  if (stack.length !== 1 || pcb[0] !== 'kicad_pcb' || first(pcb, 'arc'))
    throw Error('Check the Pulse 12 board format and convert routed arcs to straight segments.');
  return pcb;
}

function line(g, mat, [x, z], [u, v], width, y) {
  const length = Math.hypot(x-u, z-v);
  box(g, mat, (x+u)/2,y,(z+v)/2, length,.014,width, 0, 0,Math.atan2(z-v,u-x));
}

function silk(g, parent, local) {
  for (const item of parent) {
    if (!Array.isArray(item) || layer(item) !== 'F.SilkS') continue;
    const width = first(first(item, 'stroke') ?? [], 'width')?.[1];
    if (item[0].endsWith('_line')) {
      line(g, white, local(args(item, 'start')), local(args(item, 'end')), width, -.015);
    } else if (item[0] === 'fp_rect') {
      const [x,z] = args(item, 'start'), [u,v] = args(item, 'end');
      const corners = [[x,z], [u,z], [u,v], [x,v], [x,z]].map(local);
      for (let i = 0; i < 4; i++) line(g, white, corners[i], corners[i+1], width, -.015);
    } else if (item[0].endsWith('_circle')) {
      const [x,z] = local(args(item, 'center')), [u,v] = local(args(item, 'end'));
      const r = Math.hypot(x-u, z-v);
      put(g, white, new T.RingGeometry(r-width/2,r+width/2,72), x,-.012,z, -pi/2);
    } else if (item[0] === 'fp_poly') {
      const points = all(first(item, 'pts'), 'xy').map(p => {
        const [x,z] = local(p.slice(1));
        return new T.Vector2(x,-z);
      });
      put(g, white, new T.ShapeGeometry(new T.Shape(points)), 0,-.012,0, -pi/2);
    }
  }
}

// The power header is the only part fitted by hand after reflow.
function powerHeader(g, [[x,z], [,v]]) {
  box(g, black, x,1.26,(z+v)/2, 2.54,2.52,5.08,.18);
  for (const p of [z,v]) box(g, gold, x,2.3,p, .64,12,.64,.06);
}

export function circuitBoard(g) {
  const pcb = readBoard();
  // PCB Y and the workshop's Z both increase towards the operator.
  const [ox,oy] = args(first(pcb, 'setup'), 'aux_axis_origin');
  const local = ([x,y]) => [x-ox-pulseBoard.width/2, y-oy+pulseBoard.depth/2];
  const edge = all(pcb, 'gr_line').filter(e => layer(e) === 'Edge.Cuts');
  const corners = edge.map(e => local(args(e, 'start')));
  // All eight corners of the chamfered outline form a convex polygon.
  corners.sort(([x,z],[u,v]) => Math.atan2(z,x) - Math.atan2(v,u));
  const holes = [];
  const fitted = group(g, 'PulseHandParts');
  for (const fp of all(pcb, 'footprint')) {
    const [, , ref, ...fields] = all(fp, 'property').find(p => p[1] === 'Reference');
    const at = args(fp, 'at'), [x,z] = local(at), a = rad(at[2] ?? 0);
    const c = Math.cos(a), s = Math.sin(a);
    const offset = ([u,v]) => [x+u*c+v*s, z-u*s+v*c];
    const through = [];
    for (const pad of all(fp, 'pad')) {
      const pos = args(pad, 'at'), [px,pz] = offset(pos), [w,d] = args(pad, 'size');
      if (pad[2] === 'thru_hole') {
        const r = args(pad, 'drill')[0]/2;
        holes.push([px,pz,r]);
        through.push([px,pz]);
        for (const side of [1,-1]) {
          put(g, gold, new T.RingGeometry(r,w/2,24), px,side > 0 ? 0 : -1.68,pz, -side*pi/2);
        }
      } else if (ref.startsWith('FID')) {
        cyl(g, rubber, px,-.038,pz, 1.5,.06,'y',32);
        cyl(g, gold, px,0,pz, w/2,.04,'y',32);
      } else {
        box(g, gold, px,-.039,pz, w,.078,d, 0, 0,rad(pos[2] ?? 0));
      }
    }
    if (ref === 'J1') powerHeader(fitted, through);
    silk(g, fp, offset);
    if (layer(fields) === 'F.SilkS' && !ref.startsWith('FID')) {
      const [tx,tz] = offset(args(fields, 'at'));
      label(g, white, ref, tx,-.008,tz, .76*ref.length,.93, -pi/2);
    }
  }
  // Tented vias are visible through the mask. Every visible trace comes
  // from a copper segment, including the connections between the two faces.
  const lands = new Set();
  for (const seg of all(pcb, 'segment')) {
    const y = layer(seg) === 'F.Cu' ? -.044 : -1.676;
    const ends = [local(args(seg, 'start')), local(args(seg, 'end'))];
    const width = args(seg, 'width')[0];
    line(g, copper, ends[0], ends[1], width, y);
    // Round line caps preserve the actual widths at corners and junctions.
    for (const [x,z] of ends) {
      const id = [x,y,z,width].join();
      if (lands.has(id)) continue;
      lands.add(id);
      put(g, copper, new T.CircleGeometry(width/2,12), x,y,z, y > -1 ? -pi/2 : pi/2);
    }
  }
  for (const via of all(pcb, 'via')) {
    const [x,z] = local(args(via, 'at'));
    for (const y of [-.037,-1.679]) {
      cyl(g, copper, x,y,z, args(via, 'size')[0]/2,.024,'y',14);
      cyl(g, rubber, x,y,z, args(via, 'drill')[0]/2,.04,'y',12);
    }
  }
  silk(g, pcb, local);
  for (const item of all(pcb, 'gr_text').filter(t => layer(t) === 'F.SilkS')) {
    const [x,z] = local(args(item, 'at'));
    const [w,h] = args(first(first(item, 'effects'), 'font'), 'size');
    label(g, white, item[1], x,-.008,z, .94*w*item[1].length,h, -pi/2);
  }
  function outline(side) {
    const shape = new T.Shape(corners.map(([x,z]) => new T.Vector2(x,side*z)));
    for (const [x,z,r] of holes) {
      const hole = new T.Path();
      hole.absarc(x,side*z,r,0,tau);
      shape.holes.push(hole);
    }
    return shape;
  }
  put(g, substrate, new T.ExtrudeGeometry(outline(1), { bevelEnabled:false, depth:1.56, curveSegments:6 }),
    0,-.08,0, pi/2);
  put(g, mask, new T.ShapeGeometry(outline(-1),6), 0,-.06,0, -pi/2);
  put(g, mask, new T.ShapeGeometry(outline(1),6), 0,-1.66,0, pi/2);
}
