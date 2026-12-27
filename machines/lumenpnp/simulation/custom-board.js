import { clamp, mm, tau } from '../../../engine/mechanics/mechanics.js';
import {
  BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshStandardMaterial,
  PlaneGeometry, SRGBColorSpace, mergeGeometries,
} from '../../../engine/rendering/three.js';
import { artworkGeometry, drawArtwork } from './artwork-render.js';
import { packageMesh } from './package-meshes.js';
import { profileFor } from './packages.js';
import { pulseBoard, pulseFiducials, pulsePlacements } from './pulse.js';

const { width, depth } = pulseBoard;
const mask = '#512b83';
const local = p => ({ x: p.x - pulseBoard.x, z: pulseBoard.y - p.y });
const marks = pulseFiducials.map(local);

// Match the packages' terminals in local X/Z millimetres. A position
// file specifies no copper routing, so only the landing pads are plated.
const pair = (pitch, w, d) => [-1, 1].map(side => [side * pitch / 2, 0, w, d]);
const pads = {
  resistor: pair(1.56, .83, .98),
  r1206: pair(2.925, 1.125, 1.75),
  capacitor: pair(1.92, .98, 1.48),
  c0603: pair(1.55, .9, .95),
  c1206: pair(2.95, 1.15, 1.8),
  panasonicFK: pair(5, 3.2, 1.6),
  bead0603: pair(1.65, .8, .95),
  bead0805: pair(2.125, .875, 1.2),
  led: pair(1.96, 1, 1.48),
  diode: pair(3.12, 1.16, 1.25),
  sod323: pair(2.1, .6, .45),
  sod123f: pair(2.8, 1.1, 1.1),
  transistor: [[0, -1.12, 1, 1.1], [-.95, 1.12, 1, 1.1], [.95, 1.12, 1, 1.1]],
  ic: [-1, 1].flatMap(side => [-1.5, -.5, .5, 1.5].map(i => [i * 1.27, side * 2.63, .64, 1.5])),
  vssop10: [-1, 1].flatMap(side => [-2, -1, 0, 1, 2].map(i => [i * .5, side * 2.2, .3, 1.45])),
  wqfn16: [[0, 0, 1.6, 1.6], ...[-1, 1].flatMap(side => [-.75, -.25, .25, .75].flatMap(pin =>
    [[side * 1.4375, pin, .875, .25], [pin, side * 1.4375, .25, .875]]))],
};

function footprint(p) {
  const { x, z } = local(p), angle = p.angle * tau / 360;
  const lane = profileFor(p.kind);
  const w = lane.length / 2 + .57, d = lane.depth / 2 + .51;
  const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
  return { ...p, x, z, angle, w, d, rx: w * c + d * s, rz: w * s + d * c };
}

function discs(radius, points = marks, thickness = .07) {
  return points.map(({ x, z }) =>
    new CylinderGeometry(radius, radius, thickness, 32).translate(x, -thickness / 2, z));
}

function combine(pieces) {
  const geometry = mergeGeometries(pieces).scale(mm, mm, mm);
  for (const piece of pieces) piece.dispose();
  return geometry;
}

function plating(sites) {
  const pieces = discs(.58);
  for (const { x, z, angle, kind } of sites) {
    for (const [u, v, w, d] of pads[kind]) {
      const pad = new BoxGeometry(w, .07, d).translate(u, -.035, v).rotateY(angle).translate(x, 0, z);
      // A package may be flush with the edge even when its pads extend past it.
      const pos = pad.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        pos.setX(i, clamp(pos.getX(i), -width / 2, width / 2));
        pos.setZ(i, clamp(pos.getZ(i), -depth / 2, depth / 2));
      }
      pieces.push(pad);
    }
  }
  return combine(pieces);
}

function surface(job, sites) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const resolution = 22;
  canvas.width = Math.round((job.artwork?.width ?? width) * resolution);
  canvas.height = Math.round((job.artwork?.height ?? depth) * resolution);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (job.artwork) drawArtwork(job.artwork, canvas);
  else silkscreen(ctx, resolution, job.name, sites);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function silkscreen(ctx, resolution, name, sites) {
  ctx.scale(resolution, resolution);
  ctx.translate(width / 2, depth / 2);
  ctx.fillStyle = mask;
  ctx.fillRect(-width / 2, -depth / 2, width, depth);
  ctx.strokeStyle = '#ad98dc';
  ctx.lineWidth = .14;
  ctx.strokeRect(-width / 2 + 1, -depth / 2 + 1, width - 2, depth - 2);
  ctx.strokeStyle = ctx.fillStyle = '#fff8df';
  for (const { x, z } of marks) {
    ctx.beginPath();
    ctx.arc(x, z, 2, 0, tau);
    ctx.stroke();
  }
  for (const { x, z, angle, w, d, kind } of sites) {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(-angle);
    ctx.strokeRect(-w, -d, 2 * w, 2 * d);
    if (['led', 'diode', 'sod323', 'sod123f'].includes(kind)) ctx.fillRect(-w - .22, -d, .26, d * 2);
    if (kind === 'panasonicFK') {
      ctx.fillRect(-w + .22, -d + .56, .85, .17);
      ctx.fillRect(-w + .56, -d + .22, .17, .85);
    }
    if (['ic', 'transistor', 'vssop10', 'wqfn16'].includes(kind)) {
      ctx.beginPath();
      ctx.arc(-w + .35, kind === 'wqfn16' ? .35 - d : d - .35, .18, 0, tau);
      ctx.fill();
    }
    ctx.restore();
  }

  // Keep references upright and omit a label if no clear area is available.
  const occupied = [...sites, ...marks.map(p => ({ ...p, rx: 2.3, rz: 2.3 }))];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  function label(text, size, x, z) {
    ctx.font = 'bold ' + size + 'px monospace';
    const rx = ctx.measureText(text).width / 2 + .24, rz = size * .6;
    if (Math.abs(x) + rx > width / 2 - 1.2 || Math.abs(z) + rz > depth / 2 - 1.2 ||
        occupied.some(p => Math.abs(x - p.x) < rx + p.rx && Math.abs(z - p.z) < rz + p.rz)) return false;
    ctx.fillText(text, x, z);
    occupied.push({ x, z, rx, rz });
    return true;
  }
  for (const { x, z, rz, ref } of sites) {
    if (!label(ref, 1.4, x, z - rz - 1.1)) label(ref, 1.4, x, z + rz + 1.1);
  }
  ctx.fillStyle = '#9af6e5';
  label(name.replace(/\.csv$/i, ''), 2.6, 0, -32.5);
  label('USEFUL ARTS', 1.7, 0, 33);
}

export function customBoard(node, job) {
  const template = node('PulseBoard');
  const board = new Group().copy(template, false);
  board.name = 'CustomBoard';
  board.visible = true;
  // Keep the mounting clamps. The original black registration targets
  // share a mesh with Pulse's vias, so rebuild the targets below.
  const hardware = ['Graphite nylon', 'Machined steel', 'Bright alloy', 'Red PETG'];
  for (const child of template.children) {
    if (child.name === 'PulseHandParts') continue;
    const copy = child.clone();
    let keep = false;
    copy.traverse(obj => {
      obj.name = '';
      if (hardware.includes(obj.material?.name)) keep = true;
    });
    if (keep) board.add(copy);
  }

  const sites = job.placements.map(footprint);
  const { artwork } = job;
  const map = surface(job, sites);
  const layers = [];
  function layer(geometry, name, color, metalness, roughness, y, map = null, side = null) {
    const material = new MeshStandardMaterial({ name, color, metalness, roughness, map });
    const mesh = new Mesh(geometry, side ? [material, side] : material);
    mesh.position.y = y * mm;
    mesh.receiveShadow = mesh.castShadow = true;
    board.add(mesh);
    layers.push(mesh);
  }
  if (artwork) {
    const side = new MeshStandardMaterial({ name: 'Laminate', color: 0xbd9e69, metalness: .08, roughness: .55 });
    layer(artworkGeometry(artwork), 'Gerber artwork', map ? 0xffffff : 0x085443, .19, .36, 0, map, side);
    if (artwork.fallback) {
      const tabs = artwork.fiducials.map(local);
      layer(combine(discs(2.35, tabs, 1.55)), 'Fixture markers', 0x14151a, .04, .68, -.03);
      layer(combine(discs(.58, tabs)), 'Marker centres', 0xf6ba43, .55, .34, 0);
    }
  } else {
    layer(new BoxGeometry(width * mm, 1.6 * mm, depth * mm), 'Laminate', 0xbd9e69, .08, .55, -.88);
    layer(new PlaneGeometry(width * mm, depth * mm).rotateX(-Math.PI / 2),
      'Violet solder mask', map ? 0xffffff : mask, .19, .36, -.06, map);
    layer(combine(discs(1.68)), 'Fiducial surrounds', 0x101116, .04, .68, -.03);
    layer(plating(sites), 'ENIG pads', 0xf6ba43, .55, .34, 0);
  }

  const templates = new Map();
  const parts = job.placements.map(({ kind, ref }) => {
    const source = pulsePlacements.find(p => p.type === kind);
    if (!source && !templates.has(kind)) templates.set(kind, packageMesh(kind));
    const part = (source ? node('Pulse' + source.ref) : templates.get(kind)).clone();
    // Reset the movable root only. The children decode packed GLB coordinates.
    part.traverse(obj => {
      obj.name = '';
      // The SOIC's steel lettering identifies the specific Pulse timer.
      if (kind === 'ic' && obj.material?.name === 'Machined steel') obj.visible = false;
    });
    part.name = 'CustomPart:' + ref;
    part.position.set(0, 0, 0);
    part.quaternion.identity();
    part.scale.setScalar(1);
    part.visible = true;
    return part;
  });
  function dispose() {
    map?.dispose();
    for (const template of templates.values()) for (const mesh of template.children) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    for (const mesh of layers) {
      mesh.geometry.dispose();
      for (const material of [mesh.material].flat()) material.dispose();
    }
  }
  return { board, parts, dispose };
}
