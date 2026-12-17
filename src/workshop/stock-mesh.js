import { Uint32BufferAttribute, BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial } from '../three.js';
import { materials } from './processes.js';
import { Block, Bar } from './stock.js';
import { tau } from './mechanics.js';

function surface(stock, count, index) {
  const geometry = new BufferGeometry();
  for (const key of ['position', 'normal', 'color']) {
    geometry.setAttribute(key, new Float32BufferAttribute(count * 3, 3));
  }
  geometry.setIndex(index);
  const material = new MeshStandardMaterial({ ...materials[stock.spec.material], side: DoubleSide, vertexColors: true });
  const mesh = new Mesh(geometry, material);
  mesh.name = stock.spec.material + ' blank';
  return mesh;
}
function tint(attribute, i, value) { attribute.setXYZ(i, value, value, value); }

function blockMesh(stock) {
  const { nx, nz, dx, dz, spec } = stock;
  const stride = nx + 1, n = stock.field.length;
  const edge = [];
  for (let z = 0; z <= nz; z++) edge.push(z * stride);
  for (let x = 1; x <= nx; x++) edge.push(nz * stride + x);
  for (let z = nz - 1; z >= 0; z--) edge.push(z * stride + nx);
  for (let x = nx - 1; x >= 0; x--) edge.push(x);
  const mesh = surface(stock, 2 * (n + edge.length), []);
  const geometry = mesh.geometry;
  const { position, color, normal } = geometry.attributes;
  geometry.setIndex(new Uint32BufferAttribute(12 * nx * nz + 6 * (edge.length - 1), 1));
  const indices = geometry.index.array;
  const reindex = () => {
    let cursor = 0;
    function face(a, b, c) {
      if (empty[a] && empty[b] && empty[c]) return;
      indices[cursor++] = a; indices[cursor++] = b; indices[cursor++] = c;
      indices[cursor++] = a + n; indices[cursor++] = c + n; indices[cursor++] = b + n;
    }
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
      const i = z * stride + x;
      face(i, i + stride, i + 1);
      face(i + 1, i + stride, i + stride + 1);
    }
    for (let j = 0; j < edge.length - 1; j++) {
      const a = 2 * (n + j);
      indices.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], cursor);
      cursor += 6;
    }
    geometry.setDrawRange(0, cursor);
    geometry.index.needsUpdate = true;
  };
  for (let z = 0; z <= nz; z++) for (let x = 0; x <= nx; x++) {
    const i = z * stride + x;
    position.setXYZ(i, x * dx - spec.length / 2, spec.height, z * dz - spec.width / 2);
    position.setXYZ(n + i, position.getX(i), 0, position.getZ(i));
  }
  const empty = new Uint8Array(n);
  let holes = false;
  function refresh() {
    const { field, back } = stock;
    let through = false;
    // Write both surfaces in machine coordinates before computing normals.
    for (let z = 0; z <= nz; z++) for (let x = 0; x <= nx; x++) {
      const i = z * stride + x;
      const y = Math.min(field[i], stock.bottom(x,z));
      position.setY(i, field[i]);
      position.setY(n + i, y);
      empty[i] = field[i] - y < 1e-6;
      if (empty[i]) through = true;
    }
    for (const side of [0,1]) {
      if (side && !back) {
        for (let i = n; i < n*2; i++) {
          normal.setXYZ(i, 0, -1, 0);
          tint(color, i, .76);
        }
        continue;
      }
      const sign = side ? -1 : 1;
      for (let z = 0; z <= nz; z++) for (let x = 0; x <= nx; x++) {
        const i = side * n + z * stride + x;
        const a = (position.getY(i - (x ? 1 : 0)) - position.getY(i + (x < nx ? 1 : 0))) / (2 * dx);
        const b = (position.getY(i - (z ? stride : 0)) - position.getY(i + (z < nz ? stride : 0))) / (2 * dz);
        const k = sign / Math.sqrt(1 + a*a + b*b);
        normal.setXYZ(i, a*k, k, b*k);
        const h = side ? spec.height - position.getY(i) : position.getY(i);
        const row = side ? nz - z : z;
        let shade = .7 + .02 * Math.sin(row * 2.3);
        if (h < spec.height - .0001) {
          // Approximate occlusion from opposing walls of a narrow groove.
          // Broad, freshly milled faces still catch the full light.
          const span = 6; // ~1.5 mm on the block grid
          const walls = step => Math.max(0, sign * (position.getY(i-step) - position.getY(i)) +
            sign * (position.getY(i+step) - position.getY(i)));
          const cavity = Math.max(x >= span && x <= nx-span ? walls(span) : 0,
            z >= span && z <= nz-span ? walls(span*stride) : 0);
          shade = (1.06 + .06 * Math.cos(h * 41 + row * .87 + x * .13)) / (1 + 1.9*cavity);
        }
        tint(color, i, shade);
      }
    }
    edge.forEach((i, j) => {
      const a = 2 * (n + j), x = position.getX(i), z = position.getZ(i);
      const side = j < nz ? -1 : j >= nz + nx && j < nz * 2 + nx ? 1 : 0;
      for (let k = 0; k < 2; k++) {
        position.setXYZ(a+k, x, position.getY(i + n*k), z);
        normal.setXYZ(a+k, side, 0, side ? 0 : j < nz + nx ? 1 : -1);
        tint(color, a+k, .8);
      }
    });
    if (through || holes || !geometry.boundingSphere) reindex();
    holes = through;
  }
  return { mesh, refresh };
}

function barMesh(stock, maxSteps) {
  const { nx, dx, spec } = stock;
  const sides = 72, indices = [];
  const ringPair = i => {
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j, b = i * sides + (j + 1) % sides;
      indices.push(a, b, a + sides, a + sides, b, b + sides);
    }
  };
  for (let i = 0; i < nx; i++) ringPair(i);
  ringPair(nx + 1); ringPair(nx + 3);
  // Independent rings keep the sharp circular lip separate from the
  // inward-facing bore wall and the conical drill point.
  const wallStart = nx + 5;
  const capacity = 4 * maxSteps + 2;
  for (let i = 0; i < capacity; i++) ringPair(wallStart + 2*i);
  const mesh = surface(stock, (wallStart + capacity * 2) * sides, indices);
  const { position, color, normal } = mesh.geometry.attributes;
  function refresh() {
    const { field, length, end: last } = stock;
    const wall = stock.boreWall();
    const segments = Math.max(0, wall.length - 1);
    mesh.geometry.setDrawRange(0, (nx + 2 + segments) * sides * 6);
    const openings = [stock.innerRadius(0), stock.innerRadius(length)];
    for (let j = 0; j < sides; j++) {
      const cos = Math.cos(j * tau / sides), sin = Math.sin(j * tau / sides);
      for (let i = 0; i <= nx; i++) {
        // Unused rings collapse onto the end after a parting cut.
        const index = Math.min(i,last);
        const a = i * sides + j, radius = field[index];
        const slope = (field[Math.max(0, index-1)] - field[Math.min(last, index+1)]) / (2 * dx);
        const k = 1 / Math.sqrt(1 + slope*slope);
        position.setXYZ(a, index*dx, radius*cos, radius*sin);
        normal.setXYZ(a, slope*k, cos*k, sin*k);
        tint(color, a, radius < spec.diameter / 2 - .0001 ? 1.08 + .06 * Math.sin(i*2.1) : .71 + .02 * Math.sin(i*.8 + j*.09));
      }
      for (const end of [0, 1]) for (const rim of [0, 1]) {
        const a = (nx + 1 + end*2 + rim) * sides + j;
        const radius = end !== rim ? field[end * last] : openings[end];
        position.setXYZ(a, end * length, radius*cos, radius*sin);
        normal.setXYZ(a, end ? 1 : -1, 0, 0);
        tint(color, a, .86);
      }
      for (let k = 0; k < segments; k++) {
        const [start, r0] = wall[k], [end, r1] = wall[k+1];
        const dr = r0 - r1, dd = end - start, norm = Math.hypot(dr, dd) || 1;
        for (let n = 0; n < 2; n++) {
          const a = (wallStart + 2*k + n) * sides + j;
          const [d, r] = wall[k+n];
          position.setXYZ(a, length - d, r*cos, r*sin);
          normal.setXYZ(a, dr/norm, -dd*cos/norm, -dd*sin/norm);
          tint(color, a, .05 + .34 / (1 + Math.min(d, length-d)));
        }
      }
    }
  }
  return { mesh, refresh };
}

const surfaces = new Map([[Block, blockMesh], [Bar, barMesh]]);
export function makeStock(stock, maxSteps = 1) {
  const { mesh, refresh } = surfaces.get(stock.constructor)(stock, maxSteps);
  let revision = -1;
  return { mesh, update() {
    if (stock.revision === revision) return;
    refresh();
    for (const attribute of Object.values(mesh.geometry.attributes)) attribute.needsUpdate = true;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    revision = stock.revision;
  }};
}
