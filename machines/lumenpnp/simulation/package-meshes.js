import { mm, tau } from '../../../engine/mechanics/mechanics.js';
import {
  BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial,
  RoundedBoxGeometry, Shape, Vector2, mergeGeometries,
} from '../../../engine/rendering/three.js';
import { profileFor } from './packages.js';

// Loose packages outside the Pulse kit. Work in millimetres, with Y = 0
// at the solder faces and +Z towards the viewer in the top-side preview.
const sides = [-1, 1];
const tin = { name: 'Tinned contacts', color: 0xc6c6c9, metalness: .7, roughness: .31 };
const resin = { name: 'Moulded resin', color: 0x27282e, roughness: .54 };
const ink = { name: 'Polarity mark', color: 0xdedcca, roughness: .5 };
const ceramic = { name: 'Capacitor ceramic', color: 0xc49a66, roughness: .45 };
const alumina = { name: 'Alumina', color: 0xece9dc, roughness: .48 };
const ferrite = { name: 'Ferrite', color: 0x535259, roughness: .47 };
const aluminium = { name: 'Aluminium can', color: 0xced0d5, metalness: .58, roughness: .36 };

function extrusion(points, depth) {
  const shape = new Shape(points.map(([x, y]) => new Vector2(x, y)));
  return new ExtrudeGeometry(shape, { bevelEnabled: false, depth });
}

function chip({ box, kind }, { length, depth, height }) {
  const end = length < 2 ? .3 : .43;
  const core = length - 2 * end;
  if (kind === 'r1206') {
    box(alumina, 0, height * .44, 0, core + .16, height * .74, depth - .04, .045);
    box(resin, 0, height * .89, 0, core, height * .22, depth - .04, .03);
  } else {
    const body = kind === 'bead0603' || kind === 'bead0805' ? ferrite : ceramic;
    box(body, 0, height / 2 + .02, 0, core + .16, height - .04, depth - .04, .07);
  }
  for (const s of sides) box(tin, s * (length - end) / 2, height / 2, 0, end, height, depth, .045);
}

function diode({ box, kind }, { length, depth, height }) {
  const flat = kind === 'sod123f';
  const body = flat ? 2.65 : 1.7;
  box(resin, 0, height / 2 + .04, 0, body, height - .09, depth, .09);
  box(ink, -body * .32, height - .02, 0, body * .14, .04, depth - .17);
  for (const s of sides) {
    const w = flat ? .7 : .42, d = flat ? .86 : .32;
    box(tin, s * (length - w) / 2, .075, 0, w, .15, d, .024);
    box(tin, s * body / 2, .19, 0, .15, .32, d);
  }
}

// Five gull wings per side. Like the Pulse SOIC, the VSSOP sits across
// the tape. The nozzle turns this pin-one corner to KiCad's upper left.
function vssop({ box, add, dot }, { length, depth, height }) {
  box(resin, 0, height / 2 + .07, 0, length, height - .15, 3, .095);
  const reach = depth / 2;
  for (const s of sides) for (let i = -2; i <= 2; i++) {
    const lead = extrusion([
      [1.41, .5], [1.66, .5], [reach - .5, 0], [reach, 0],
      [reach, .12], [reach - .42, .12], [1.73, .62], [1.41, .62],
    ], .21);
    add(tin, lead.rotateY(-s * tau / 4).translate(i * .5 + s * .105, 0, 0));
  }
  dot(-1, height, 1);
}

function wqfn({ box, add, dot }, { length, depth, height }) {
  box(resin, 0, height / 2 + .035, 0, length, height - .08, depth, .055);
  for (const s of sides) for (const t of [-.75, -.25, .25, .75]) {
    box(tin, s * 1.3, .075, t, .4, .15, .23);
    box(tin, t, .075, s * 1.3, .23, .15, .4);
  }
  // Exposed centre pad, with the clipped corner pointing to pin one.
  add(tin, extrusion([[-.8, -.55], [-.55, -.8], [.8, -.8], [.8, .8], [-.8, .8]], .1)
    .rotateX(tau / 4).translate(0, .1, 0));
  dot(-1, height, -1);
}

function electrolytic({ box, add }, { length, depth, height }) {
  // Panasonic FK base with chamfers at the positive terminal. The black
  // sector on the opposite edge of the aluminium lid marks negative.
  const r = depth / 2;
  add(resin, extrusion([[-r, 1.8], [-r, -1.8], [-1.8, -r], [r, -r], [r, r], [-1.8, r]], .59)
    .rotateX(tau / 4).translate(0, .69, 0));
  for (const s of sides) box(tin, s * (length / 2 - 1.25), .12, 0, 2.5, .24, .72, .045);
  function can(mat, top, bottom, y0, y1) {
    add(mat, new CylinderGeometry(top, bottom, y1 - y0, 48).translate(0, (y0 + y1) / 2, 0));
  }
  can(aluminium, 3.15, 3.05, .69, 1.06);
  can(aluminium, 3, 3.15, 1.06, 1.24);
  can(aluminium, 3.15, 3, 1.24, 1.43);
  can(aluminium, 3.15, 3.15, 1.43, height - .13);
  can(aluminium, 3.02, 3.15, height - .13, height - .04);
  can(tin, 2.83, 2.88, height - .04, height - .01);
  const stripe = new Shape();
  stripe.absarc(0, 0, 2.83, -.93, .93, false);
  add(resin, new ExtrudeGeometry(stripe, { bevelEnabled: false, depth: .015 })
    .rotateX(tau / 4).translate(0, height - .005, 0));
  box(ink, 2.27, height - .006, 0, .55, .012, .1);
}

const bodies = {
  c0603: chip, c1206: chip, r1206: chip, bead0603: chip, bead0805: chip,
  sod323: diode, sod123f: diode, vssop10: vssop, wqfn16: wqfn, panasonicFK: electrolytic,
};

// One draw per finish. A board owns one template per installed package
// and all its placements share those geometries and materials.
export function packageMesh(kind) {
  const parts = new Map();
  function add(finish, piece) {
    if (!parts.has(finish)) parts.set(finish, []);
    parts.get(finish).push(piece.index ? piece.toNonIndexed() : piece);
  }
  function box(finish, x, y, z, w, h, d, radius) {
    const mesh = radius ? new RoundedBoxGeometry(w, h, d, 1, radius) : new BoxGeometry(w, h, d);
    add(finish, mesh.translate(x, y, z));
  }
  function dot(x, height, z) {
    add(ink, new CylinderGeometry(.14, .14, .04, 16).translate(x, height - .02, z));
  }
  bodies[kind]({ add, box, dot, kind }, profileFor(kind));
  const group = new Group();
  for (const [finish, pieces] of parts) {
    const geometry = mergeGeometries(pieces).scale(mm, mm, mm);
    const mesh = new Mesh(geometry, new MeshStandardMaterial(finish));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    for (const piece of pieces) piece.dispose();
  }
  return group;
}
