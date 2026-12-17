import { outline as insertOutline } from './tool-post.js';
// Millimetre tooling adapted from the original machine-shop reconstruction.
import { BoxGeometry, BufferGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry,
  Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, RoundedBoxGeometry,
  Shape, Vector3, mergeGeometries } from '../three.js';
import { mm, tau } from './mechanics.js';

export function metal(color, metalness = .8, roughness = .32) {
  return new MeshStandardMaterial({ color, metalness, roughness });
}
const steel = metal(0xb6c0c7), dark = metal(0x373e48), iron = metal(0x202730, .55);
const alloy = metal(0x808997), carbide = metal(0xf4b448, .7), flute = metal(0xd7dee3);
flute.side = carbide.side = DoubleSide;

export function group(parent, name, x = 0, y = 0, z = 0) {
  const part = new Group();
  part.name = name;
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}
export function mount(parent, name) {
  const part = group(parent, name);
  part.scale.setScalar(mm);
  return part;
}
export function discard(object) {
  if (!object) return;
  object.removeFromParent();
  object.traverse(child => child.geometry?.dispose());
}
export function mesh(parent, material, geometry, x, y, z) {
  const part = new Mesh(geometry, material);
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}
export function box(parent, material, x, y, z, w, h, d, bevel = 0) {
  return mesh(parent, material, bevel ? new RoundedBoxGeometry(w, h, d, 1, bevel) : new BoxGeometry(w, h, d), x, y, z);
}
export function cylinder(parent, material, x, y, z, radius, height, sides = 40, bottom = radius) {
  return mesh(parent, material, new CylinderGeometry(radius, bottom, height, sides), x, y, z);
}

// glTF batches the cabinet hardware and fasteners by material. Split a
// complete component out of a batch in its own millimetre coordinate frame.
export function detachPart(pivot, part, contains, keep = true) {
  pivot.updateWorldMatrix(true, false);
  part.updateWorldMatrix(true, false);
  const local = pivot.matrixWorld.clone().invert().multiply(part.matrixWorld);
  const geometry = part.geometry;
  const pos = geometry.attributes.position, indices = geometry.index.array;
  const vertex = new Vector3(), selected = [], other = [];
  for (let i = 0; i < indices.length; i += 3) {
    vertex.fromBufferAttribute(pos, indices[i]).applyMatrix4(local);
    const group = contains(vertex) ? selected : other;
    group.push(indices[i], indices[i + 1], indices[i + 2]);
  }
  if (!selected.length) throw Error('No ' + pivot.name + ' geometry in ' + part.name);
  geometry.setIndex(other);
  if (!keep) return;
  const piece = geometry.clone().setIndex(selected).toNonIndexed();
  // Meshopt stores positions as normalised integers. Millimetre coordinates
  // exceed that range, so keep the imported transform on the mesh.
  const object = new Mesh(piece, part.material);
  object.applyMatrix4(local);
  pivot.add(object);
  return object;
}

export function clampBolt(parent, node, slide) {
  const spec = slide.spec.bolt;
  const pivot = mount(parent, slide.spec.name + ' bolt');
  pivot.position.fromArray(spec.origin).multiplyScalar(mm);
  for (const name of spec.parts) detachPart(pivot, node(name), v => v.length() <= spec.radius);
  cylinder(pivot, steel, 0, -2, 0, 2.6, 4);
  return pivot;
}

// Batch rigid details by material, while keeping each moving link separate.
export function batch(parent) {
  const groups = new Map();
  for (const part of [...parent.children]) {
    if (!part.isMesh) continue;
    part.updateMatrix();
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    g.applyMatrix4(part.matrix);
    g.deleteAttribute('uv');
    if (!groups.has(part.material)) groups.set(part.material, []);
    groups.get(part.material).push(g);
    discard(part);
  }
  for (const [material, list] of groups) {
    mesh(parent, material, mergeGeometries(list), 0, 0, 0);
    for (const g of list) g.dispose();
  }
}

function clamps(parent, blank) {
  const root = group(parent, 'Step clamps');
  const straps = [];
  const height = blank.height;
  for (const side of [-1, 1]) for (const slot of [-1, 1]) {
    const base = group(root, 'Toe clamp', side * (blank.length / 2 + 12), 0, slot * 19.05);
    if (side < 0) base.rotation.y = Math.PI;
    const strap = group(base, 'Strap', 0, height, 0);
    straps.push(strap);
    box(base, dark, 0, -3.65, 0, 14, 2.2, 9.6, .3);
    cylinder(base, alloy, 0, (height + 12) / 2, 0, 2.55, height + 20);
    for (let i = -2; i <= 27; i++) cylinder(base, steel, 0, height + i * .59, 0, 2.81, .26, 20, 2.64);
    for (let i = 0; i < 6; i++) {
      const h = height * (.5 + (i + 1) / 12);
      box(base, i % 2 ? dark : iron, 18 + 1.1 * i, h / 2, 0, 13 - 2.2 * i, h, 14, .15);
    }
    for (const z of [-5, 5]) box(strap, dark, 0, 3.15, z, 33, 6.3, 3.4, .53);
    box(strap, dark, -14.25, 3.15, 0, 10.6, 6.3, 12.9, .54);
    box(strap, dark, 15, 3.15, 0, 13, 6.3, 12.9, .51);
    box(strap, iron, -14.5, 1.5, 0, 10, 3, 13, .25);
    cylinder(strap, steel, 0, 6.94, 0, 6.33, 1.29);
    cylinder(strap, dark, 0, 9.8, 0, 5.66, 4.72, 6);
    cylinder(strap, alloy, 0, 12.3, 0, 5.3, .45, 6, 5.67);
    batch(strap);
    batch(base);
  }
  return { root, set(open) {
    for (const strap of straps) {
      strap.position.y = height + 3.55 * open;
      strap.rotation.y = open * 1.24;
    }
  }};
}

function jaws(nodes, spec, stock) {
  const links = spec.jaws.map(name => {
    const jaw = nodes(name);
    return { jaw, direction: jaw.position.clone().normalize() };
  });
  return { set(open) {
    const closed = stock ? stock.gripRadius(spec.gripDepth) : 3;
    const radius = closed + (spec.maxRadius - closed) * open;
    for (const { jaw, direction } of links) jaw.position.copy(direction).multiplyScalar(radius * mm);
  }};
}

export const fixtures = {
  clamps: (parent, nodes, spec, stock) => stock && clamps(parent, stock.spec),
  jaws: (parent, nodes, spec, stock) => jaws(nodes, spec, stock),
};

export function collet(root) {
  // Collet holder and locknut. The tip is 64 mm below the spindle nose.
  cylinder(root, steel, 0, -6, 0, 8.5, 12);
  cylinder(root, dark, 0, -12, 0, 8.25, 5);
  cylinder(root, steel, 0, -16.7, 0, 8.24, 8, 48, 10.4);
  cylinder(root, iron, 0, -24.6, 0, 11.2, 10.8);
  cylinder(root, alloy, 0, -30.94, 0, 11.2, 2, 48, 8.9);
  const face = new Shape(), bore = new Shape();
  face.absarc(0, 0, 6, 0, tau, false);
  bore.absarc(0, 0, 3.2, 0, tau, true);
  face.holes.push(bore);
  mesh(root, steel, new ExtrudeGeometry(face, { depth: .92, bevelSize: .16,
    bevelThickness: .16, bevelSegments: 2 }).rotateX(-Math.PI/2), 0,-32.74,0);
  cylinder(root, iron, 0, -31.94, 0, 3.25, .1);
  for (let i=0; i<6; i++) {
    const a=i*tau/6;
    box(root,iron,4.5*Math.sin(a),-32.91,4.5*Math.cos(a),.27,.04,2.6).rotation.y=a;
  }
  for (let i = 0; i < 8; i++) {
    const a = i * tau / 8;
    box(root, dark, Math.sin(a) * 11.14, -23.6, Math.cos(a) * 11.14, 2.6, 6.6, .48).rotation.y = a;
  }
  batch(root);
}

export function endMill(parent, tool) {
  const root = group(parent, tool.name);
  const r = tool.radius;
  cylinder(root, steel, 0, -34.5, 0, Math.max(3, r), 24.5);
  cylinder(root, alloy, 0, -46.5, 0, Math.max(3, r), 2, 32, r);
  mesh(root, tool.shape === 'vee' || r < 2 ? carbide : flute, flutes(tool, 18), 0, -64, 0);
  batch(root);
  return root;
}

function millTool(root, tool) {
  collet(root);
  endMill(root, tool);
}

export function flutes(tool, length) {
  const r = tool.radius;
  const vertices = [], triangles = [], sides = 64;
  const teeth = tool.shape === 'flat' && r >= 2 ? 4 : 2;
  for (let row = 0; row <= length * 4; row++) {
    const h = row * .25;
    const radius = tool.shape === 'ball' && h < r ? Math.sqrt(2 * r * h - h * h)
      : tool.point ? r * Math.min(1, h / tool.point) : tool.shape === 'vee' ? Math.min(r, h) : r;
    for (let j = 0; j < sides; j++) {
      const phase = j * teeth / sides % 1;
      const depth = phase < .12 ? 1 : phase < .74 ? 1 - (phase - .12) * .79 : .51 + (phase - .74) * 1.88;
      const angle = j * tau / sides + .5 * h / r;
      vertices.push(radius * depth * Math.cos(angle), h, radius * depth * Math.sin(angle));
      const i = row * sides + j, next = row * sides + (j + 1) % sides;
      if (row) triangles.push(i - sides, i, next - sides, next - sides, i, next);
    }
  }
  if (tool.shape === 'flat') {
    const centre = vertices.length / 3;
    vertices.push(0, 0, 0);
    for (let j = 0; j < sides; j++) triangles.push(centre, j, (j + 1) % sides);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

// +Z runs from the cutting edge back along the shank. The same holder
// stands upright on the board and lies across the slide in the tool post.
function latheTool(root, tool) {
  const { radius: r, shape, profile } = tool;
  const parting = shape === 'groove';
  const neck = parting ? 12.5 : 8;
  box(root, iron, 0, -3.5, (57 + neck) / 2, 6, 7, 57 - neck, .27);
  box(root, dark, 0, -3.5, neck + 2, 6.25, 7.15, 4, .2);
  const back = neck + 2, front = Math.max(2, profile(0, r), profile(r, r)) + .3;
  box(root, alloy, 0, -4.15, (front + back) / 2, parting ? 2*r - .16 : 5.4, 4.7, back - front, .18);
  const outline = new Shape();
  for (const [i, [x, z]] of insertOutline(tool).entries()) {
    if (!i) outline.moveTo(x, -z);
    else outline.lineTo(x, -z);
  }
  outline.closePath();
  const thickness = parting ? 3 : 2.1;
  const tip = new ExtrudeGeometry(outline, { depth: thickness, bevelEnabled: false });
  mesh(root, shape === 'round' || parting ? flute : carbide,
    tip.rotateX(-Math.PI / 2), 0, -thickness, 0);
  if (!parting) {
    cylinder(root, dark, 0, 0, 5.8, 1.25, .22, 24);
    cylinder(root, steel, 0, .1, 5.8, .92, .16, 24);
    cylinder(root, iron, 0, .2, 5.8, .48, .1, 6);
  }
  cylinder(root, alloy, 0, .02, neck + 2, 1.48, .3, 32);
  cylinder(root, iron, 0, .21, neck + 2, .8, .16, 6);
}

const cutters = { flat: millTool, ball: millTool, vee: millTool,
  round: latheTool, groove: latheTool, turn: latheTool, bead: latheTool };
export function makeTool(parent, tool) {
  const root = group(parent, tool.name);
  cutters[tool.shape](root, tool);
  batch(root);
  return root;
}
