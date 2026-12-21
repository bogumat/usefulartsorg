import { Uint32BufferAttribute, BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial } from './three.js';
import { materials } from '../materials/materials.js';
import { Block, Bar } from '../materials/stock.js';
import { barTiles, blockTiles, stockRaycast } from './stock-tiles.js';
import { tau } from '../mechanics/mechanics.js';

function surface(stock, count, index) {
  const geometry = new BufferGeometry();
  for (const key of ['position', 'normal', 'color']) {
    geometry.setAttribute(key, new Float32BufferAttribute(count * 3, 3));
  }
  geometry.setIndex(index);
  const material = new MeshStandardMaterial({ ...materials[stock.spec.material], side: DoubleSide, vertexColors: true });
  const mesh = new Mesh(geometry, material);
  mesh.name = stock.spec.material + ' blank';
  mesh.raycast = stockRaycast;
  return mesh;
}
function tint(attribute, i, value) { attribute.setXYZ(i, value, value, value); }

// Rig updates for contacts can precede a render, or several updates can occur
// off camera. Accumulate until Three uploads the data, bounding pending work.
function upload(attribute, start, count) {
  const ranges = attribute.updateRanges, last = ranges.at(-1);
  if (last && start+count >= last.start && start <= last.start + last.count) {
    const end = Math.max(last.start+last.count, start+count);
    last.start = Math.min(last.start, start);
    last.count = end-last.start;
  } else if (ranges.length >= 128) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, attribute.array.length);
  } else attribute.addUpdateRange(start, count);
}
function fullUpload(attribute) {
  attribute.clearUpdateRanges();
  if (attribute.version) attribute.addUpdateRange(0, attribute.array.length);
  attribute.needsUpdate = true;
}

// Pack upper/lower triangles into one draw with the perimeter fixed at the
// end. A breakthrough replaces each removed pair with the first live pair.
// Slot changes don't move any vertices or invalidate distant tile contacts.
function blockIndex(geometry, stock, empty, edgeLength) {
  const { nx, nz } = stock, stride = nx + 1, n = empty.length;
  const slots = new Int32Array(2*nx*nz), faces = new Uint32Array(slots.length);
  const wallStart = 6*slots.length;
  const index = new Uint32BufferAttribute(wallStart + 6*(edgeLength-1), 1);
  geometry.setIndex(index);
  const data = index.array;
  for (let j = 0; j < edgeLength-1; j++) {
    const a = 2 * (n + j);
    data.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], wallStart + 6*j);
  }
  blockTiles(geometry, stock, slots, wallStart);
  let first;
  function prepend(face, a, b, c) {
    if (empty[a] && empty[b] && empty[c]) return;
    first--;
    let i = 6*first;
    data[i++] = a; data[i++] = b; data[i++] = c;
    data[i++] = a+n; data[i++] = c+n; data[i] = b+n;
    slots[face] = first;
    faces[first] = face;
  }
  function remove(face, a, b, c) {
    const slot = slots[face];
    if (slot < 0 || !empty[a] || !empty[b] || !empty[c]) return;
    slots[face] = -1;
    const source = first++;
    if (slot === source) return;
    const start = 6*slot;
    data.copyWithin(start, 6*source, 6*source+6);
    upload(index, start, 6);
    faces[slot] = faces[source];
    slots[faces[slot]] = slot;
  }
  return changes => {
    const { x0, x1, z0, z1 } = changes ?? { x0:0, x1:nx, z0:0, z1:nz };
    const update = changes ? remove : prepend;
    if (!changes) { slots.fill(-1); first = slots.length; }
    const before = first;
    for (let z = Math.min(nz-1,z1); z >= Math.max(0,z0-1); z--) {
      for (let x = Math.min(nx-1,x1); x >= Math.max(0,x0-1); x--) {
        const i = z * stride + x, f = 2*(z*nx+x);
        update(f+1, i+1, i+stride, i+stride+1);
        update(f, i, i+stride, i+1);
      }
    }
    geometry.setDrawRange(6*first, index.count - 6*first);
    if (!changes) fullUpload(index);
    else if (before !== first && index.updateRanges.length) index.needsUpdate = true;
  };
}

function blockMesh(stock) {
  const { nx, nz, dx, dz, spec } = stock;
  const stride = nx + 1, n = stock.field.length;
  const edge = [];
  for (let z = 0; z <= nz; z++) edge.push(z * stride);
  for (let x = 1; x <= nx; x++) edge.push(nz * stride + x);
  for (let z = nz - 1; z >= 0; z--) edge.push(z * stride + nx);
  for (let x = nx - 1; x >= 0; x--) edge.push(x);
  const mesh = surface(stock, 2 * (n + edge.length), null);
  const geometry = mesh.geometry;
  const { position, color, normal } = geometry.attributes;
  const empty = new Uint8Array(n);
  const reindex = blockIndex(geometry, stock, empty, edge.length);
  for (let z = 0; z <= nz; z++) for (let x = 0; x <= nx; x++) {
    const i = z * stride + x;
    position.setXYZ(i, x * dx - spec.length / 2, spec.height, z * dz - spec.width / 2);
    position.setXYZ(n + i, position.getX(i), 0, position.getZ(i));
  }
  const span = 6; // ~1.5 mm of opposing wall for groove occlusion
  function refresh(changes) {
    const { field, back } = stock;
    const { x0, x1, z0, z1 } = changes ?? { x0:0, x1:nx, z0:0, z1:nz };
    let topology = !changes, underside = !changes;
    // Set both heights before evaluating any neighbouring slopes. Usually
    // cutting only moves the top. Removing an island may also lower its back.
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const i = z * stride + x;
        const y = Math.min(field[i], stock.bottom(x,z));
        position.setY(i, field[i]);
        if (position.getY(n+i) !== Math.fround(y)) {
          position.setY(n+i, y);
          underside = true;
        }
        const gone = +(field[i] - y < 1e-6);
        if (gone !== empty[i]) { empty[i] = gone; topology = true; }
      }
    }
    if (topology) reindex(changes);
    for (const tile of geometry.stockTiles) {
      if (tile.x0 <= x1 && tile.x1 >= x0 && tile.z0 <= z1 && tile.z1 >= z0) tile.version++;
    }
    const left = Math.max(0,x0-span), right = Math.min(nx,x1+span);
    for (let side = 0; side <= +underside; side++) {
      if (side && !back) {
        for (let i = n; i < n*2; i++) {
          normal.setXYZ(i, 0, -1, 0);
          tint(color, i, .76);
        }
        continue;
      }
      const sign = side ? -1 : 1;
      for (let z = Math.max(0,z0-span); z <= Math.min(nz,z1+span); z++) {
        const start = side*n + z*stride;
        const row = side ? nz - z : z;
        const base = .7 + .02 * Math.sin(row * 2.3);
        for (let x = left; x <= right; x++) {
          const i = start + x;
          const a = (position.getY(i - (x ? 1 : 0)) - position.getY(i + (x < nx ? 1 : 0))) / (2 * dx);
          const b = (position.getY(i - (z ? stride : 0)) - position.getY(i + (z < nz ? stride : 0))) / (2 * dz);
          const k = sign / Math.sqrt(1 + a*a + b*b);
          normal.setXYZ(i, a*k, k, b*k);
          const h = side ? spec.height - position.getY(i) : position.getY(i);
          let shade = base;
          if (h < spec.height - .0001) {
            const walls = step => Math.max(0, sign * (position.getY(i-step) - position.getY(i)) +
              sign * (position.getY(i+step) - position.getY(i)));
            const cavity = Math.max(x >= span && x <= nx-span ? walls(span) : 0,
              z >= span && z <= nz-span ? walls(span*stride) : 0);
            shade = (1.06 + .06 * Math.cos(h * 41 + row * .87 + x * .13)) / (1 + 1.9*cavity);
          }
          tint(color, i, shade);
        }
        if (changes) {
          if (z >= z0 && z <= z1) upload(position, (start+x0)*3, (x1-x0+1)*3);
          upload(normal, (start+left)*3, (right-left+1)*3);
          upload(color, (start+left)*3, (right-left+1)*3);
        }
      }
    }
    if (!x0 || !z0 || x1 === nx || z1 === nz) edge.forEach((i, j) => {
      const a = 2 * (n + j), x = position.getX(i), z = position.getZ(i);
      const side = j < nz ? -1 : j >= nz + nx && j < nz * 2 + nx ? 1 : 0;
      for (let k = 0; k < 2; k++) {
        if (changes) {
          const y = position.getY(i+n*k);
          if (position.getY(a+k) !== y) {
            position.setY(a+k, y);
            upload(position, 3*(a+k), 3);
          }
        } else {
          position.setXYZ(a+k, x, position.getY(i + n*k), z);
          normal.setXYZ(a+k, side, 0, side ? 0 : j < nz + nx ? 1 : -1);
          tint(color, a+k, .8);
        }
      }
    });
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
  barTiles(mesh.geometry, stock, sides);
  const tiles = mesh.geometry.stockTiles;
  const cosine = Array.from({length:sides}, (_,j) => Math.cos(j * tau / sides));
  const sine = Array.from({length:sides}, (_,j) => Math.sin(j * tau / sides));
  function rings(first, end) {
    for (const attr of [position, normal, color]) upload(attr, first*sides*3, (end-first)*sides*3);
  }
  function refresh(changes) {
    const { field, length, end: last } = stock;
    const { x0, x1, bore } = changes ?? { x0:0, x1:nx, bore:true };
    const caps = bore || !x0 || x1 >= last;
    for (let i=0; i<tiles.length-1; i++) {
      const tile = tiles[i];
      tile.end = last;
      if (tile.x0 <= x1 && tile.x1 >= x0) tile.version++;
    }
    if (x0 <= x1) {
      const first = Math.max(0,x0-1), end = x1+1 >= last ? nx : x1+1;
      for (let i = first; i <= end; i++) {
        // Unused rings collapse onto the end after a parting cut.
        const index = Math.min(i,last), radius = field[index];
        const slope = (field[Math.max(0, index-1)] - field[Math.min(last, index+1)]) / (2 * dx);
        const k = 1 / Math.sqrt(1 + slope*slope);
        const turned = radius < spec.diameter / 2 - .0001;
        const shade = turned ? 1.08 + .06 * Math.sin(i*2.1) : 0;
        for (let j = 0; j < sides; j++) {
          const a = i * sides + j, cos = cosine[j], sin = sine[j];
          position.setXYZ(a, index*dx, radius*cos, radius*sin);
          normal.setXYZ(a, slope*k, cos*k, sin*k);
          tint(color, a, turned ? shade : .71 + .02 * Math.sin(i*.8 + j*.09));
        }
      }
      if (changes) rings(first,end+1);
    }
    if (!caps) return;
    tiles.at(-1).version++;
    const wall = stock.boreWall();
    const segments = Math.max(0, wall.length - 1);
    mesh.geometry.setDrawRange(0, (nx + 2 + segments) * sides * 6);
    const openings = [stock.innerRadius(0), stock.innerRadius(length)];
    for (let j = 0; j < sides; j++) {
      const cos = cosine[j], sin = sine[j];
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
    if (changes) rings(nx+1, wallStart+2*segments);
  }
  return { mesh, refresh };
}

const surfaces = new Map([[Block, blockMesh], [Bar, barMesh]]);
export function makeStock(stock, maxSteps = 1) {
  const { mesh, refresh } = surfaces.get(stock.constructor)(stock, maxSteps);
  const { geometry } = mesh;
  let revision = -1;
  return { mesh, update() {
    if (stock.revision === revision) return;
    const changes = stock.takeChanges(revision);
    refresh(changes);
    for (const attribute of Object.values(geometry.attributes)) {
      if (changes) attribute.needsUpdate = true;
      else fullUpload(attribute);
    }
    // Detached pieces only get this first update. Preserve their exact
    // centre and framing for pickup and inspection. On later edits the
    // original envelope also covers a restored or reversed blank.
    if (revision === -1) geometry.computeBoundingSphere();
    else geometry.boundingBox.getBoundingSphere(geometry.boundingSphere);
    revision = stock.revision;
  }};
}
