import { angledEnvelope } from '../processes/turning/tool-post.js';
import { MillSetup } from '../processes/milling/mill-setup.js';
import { clamp } from '../mechanics/mechanics.js';

// A pass is a continuous period of powered cutting. Copy on the first
// actual chip, so jogging in air never consumes an undo slot.
class Stock {
  constructor(spec) {
    this.spec = { ...spec };
    this.history = [];
    this.volume = 0;
    this.revision = 0;
    this.changes = null;
    this.parted = false;
    this.flipped = false;
    this.endPass();
  }
  get dimensions() { return this.spec; }
  endPass() {
    this.previous = null;
    this.recording = false;
  }
  recordPass() {
    if (!this.recording) {
      const { field, back, volume, bore, backBore, flipped, parted } = this;
      this.history.push({ field: field.slice(), back: back?.slice(), volume, bore, backBore, flipped, parted });
      if (this.history.length > 14) this.history.shift();
      this.recording = true;
    }
  }
  // Re-fixturing is a separate, undoable operation, never a cutting sweep.
  remount(reset) {
    this.endPass();
    if (reset && !this.volume && !this.flipped) return;
    this.recordPass();
    if (reset) {
      this.field.fill(this.spec.height ?? this.spec.diameter / 2);
      this.back = this.bore = this.backBore = undefined;
      this.volume = 0;
      this.flipped = false;
    } else {
      this.flip();
      this.flipped = !this.flipped;
    }
    this.parted = false;
    this.changes = null;
    this.revision++;
    this.endPass();
  }
  // A fast CNC frame can cut several segments before the renderer or the
  // contact solver sees it. Keep the union until a mesh catches up. A new
  // mesh or one that missed a batch can always rebuild from the field.
  pendingChanges() {
    return this.changes ??= { from: this.revision, x0: Infinity, x1: -1, z0: Infinity, z1: -1, bore: false };
  }
  changedSample(x, z = 0) {
    const area = this.pendingChanges();
    area.x0 = Math.min(x, area.x0);
    area.x1 = Math.max(x, area.x1);
    area.z0 = Math.min(z, area.z0);
    area.z1 = Math.max(z, area.z1);
  }
  takeChanges(revision) {
    const changes = this.changes;
    this.changes = null;
    return changes?.from === revision ? changes : null;
  }
  remove(index, depth, volume, x, z = 0) {
    this.recordPass();
    // Weight the contact by the material actually removed. On a bar the
    // previous field value is a radius, on a block it is a surface height.
    this.contactX += x * volume;
    this.contactZ += z * volume;
    this.contactHeight += this.field[index] * volume;
    this.volume += volume;
    this.field[index] = depth;
  }
  undo() {
    const snapshot = this.history.pop();
    if (!snapshot) return;
    this.endPass();
    Object.assign(this, snapshot);
    this.changes = null;
    this.revision++;
  }
  // Test the entire path against the same samples and edge profile as a cut.
  // Probing stops before the first removal, leaving the current pass untouched.
  blocks(a, b, cutter) {
    return this.sweep(a, b, cutter, true) === true;
  }
  cut(point, cutter) {
    const a = this.previous || point;
    this.previous = point;
    if (a !== point && a.x === point.x && a.y === point.y && a.z === point.z) return;
    const before = this.volume;
    this.contactX = this.contactZ = this.contactHeight = 0;
    const released = this.sweep(a, point, cutter);
    const volume = this.volume - before;
    if (volume <= 0) return;
    this.revision++;
    return { point, volume, released, x: this.contactX / volume, z: this.contactZ / volume, height: this.contactHeight / volume };
  }
}

// Sweep a radially symmetric cutter along a 3D segment. For ramps, evaluate
// the minimum of the tool profile over the part of the path inside its radius.
function envelope(dx, dz, vx, vz, a, b, tool) {
  if (tool.edges) return angledEnvelope(dx, vx, a, b, tool.edges);
  const length2 = vx * vx + vz * vz;
  const t = length2 ? (dx * vx + dz * vz) / length2 : 0;
  const near = clamp(t, 0, 1);
  const distance2 = (dx - near * vx) ** 2 + (dz - near * vz) ** 2;
  const r2 = tool.radius ** 2;
  if (distance2 > r2 + 1e-8) return Infinity;
  if (!length2 || (a === b && tool.shape !== 'bead')) return Math.min(a, b) + tool.profile(Math.sqrt(distance2), tool.radius);
  const lateral2 = Math.max(0, distance2 - length2 * (near - t) ** 2);
  const span = Math.sqrt(Math.max(0, r2 - lateral2) / length2);
  const rise = b - a;
  if (tool.shape === 'bead') {
    // A concave edge has its minimum at either end of the swept interval.
    const at = u => a + rise * u + tool.profile(Math.abs(dx - vx * u), tool.radius);
    return Math.min(at(Math.max(0, t - span)), at(Math.min(1, t + span)));
  }
  let shift = span;
  if (tool.shape === 'ball' || tool.shape === 'round') {
    shift *= Math.abs(rise) / Math.sqrt(length2 + rise ** 2);
  } else if (tool.shape === 'vee' || tool.shape === 'turn') {
    const slope = tool.profile(1, tool.radius);
    const divisor = length2 * slope ** 2 - rise ** 2;
    if (divisor > 0) shift = Math.min(span, Math.abs(rise) * Math.sqrt(lateral2 / (length2 * divisor)));
  }
  const u = clamp(t - Math.sign(rise) * shift, 0, 1);
  return a + u * rise + tool.profile(Math.hypot(dx - u * vx, dz - u * vz), tool.radius);
}

export class Block extends Stock {
  constructor(spec, nx = 2 * Math.ceil(spec.length / .5), nz = 2 * Math.ceil(spec.width / .5)) {
    super(spec);
    this.setup = new MillSetup(spec);
    this.nx = nx;
    this.nz = nz;
    this.dx = spec.length / this.nx;
    this.dz = spec.width / this.nz;
    this.field = new Float32Array((this.nx + 1) * (this.nz + 1)).fill(spec.height);
  }
  // Each face stores heights in its own machining coordinates. A half turn
  // around X reverses the row (Z), preserving X and the original samples.
  flip() {
    const next = this.back ?? new Float32Array(this.field.length).fill(this.spec.height);
    this.back = this.field;
    this.field = next;
  }
  bottom(x, z) {
    if (!this.back) return 0;
    return Math.fround(this.spec.height) - this.back[(this.nz - z) * (this.nx + 1) + x];
  }
  sweep(a, b, tool, probe = false) {
    const { nx, nz, dx, dz, field, spec } = this;
    const floor = Math.min(a.y, b.y);
    let breakthrough = false;
    if (floor >= spec.height) return;
    const x0 = Math.max(0, Math.ceil((Math.min(a.x, b.x) - tool.radius + spec.length / 2) / dx));
    const x1 = Math.min(nx, Math.floor((Math.max(a.x, b.x) + tool.radius + spec.length / 2) / dx));
    const z0 = Math.max(0, Math.ceil((Math.min(a.z, b.z) - tool.radius + spec.width / 2) / dz));
    const z1 = Math.min(nz, Math.floor((Math.max(a.z, b.z) + tool.radius + spec.width / 2) / dz));
    // A sharp tip can sit between samples. On an intact planar cell the
    // nearest point to the start is also nearest to an axis-aligned sweep.
    // Cut cells and through holes use the sampled cutting test below.
    if (probe) {
      const top = Math.fround(spec.height);
      for (let z = Math.max(0,z0-1); z <= z1 && z < nz; z++) {
        const pz = z * dz - spec.width / 2 - a.z;
        for (let x = Math.max(0,x0-1); x <= x1 && x < nx; x++) {
          const i = z * (nx+1) + x;
          if (field[i] !== top || field[i+1] !== top || field[i+nx+1] !== top || field[i+nx+2] !== top) continue;
          if (this.back && (this.bottom(x,z) >= top || this.bottom(x+1,z) >= top ||
            this.bottom(x,z+1) >= top || this.bottom(x+1,z+1) >= top)) continue;
          const px = x * dx - spec.length / 2 - a.x;
          if (envelope(clamp(0,px,px+dx), clamp(0,pz,pz+dz), b.x-a.x, b.z-a.z, a.y, b.y, tool) < spec.height - 1e-8) return true;
        }
      }
    }
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const i = z * (nx + 1) + x;
      if (field[i] <= floor) continue;
      const bottom = this.bottom(x,z);
      const depth = Math.fround(Math.max(bottom, envelope(x * dx - spec.length / 2 - a.x, z * dz - spec.width / 2 - a.z,
        b.x - a.x, b.z - a.z, a.y, b.y, tool)));
      if (depth < field[i]) {
        if (probe) return true;
        if (depth - bottom < 1e-6) breakthrough = true;
        const area = dx * dz * (x === 0 || x === nx ? .5 : 1) * (z === 0 || z === nz ? .5 : 1);
        this.remove(i, depth, (field[i] - depth) * area, x * dx - spec.length / 2, z * dz - spec.width / 2);
        this.changedSample(x, z);
      }
    }
    if (breakthrough) return this.separate();
  }
  // Only a new through-cut can disconnect material. Follow the same triangle
  // edges as the render mesh and keep every island under a toe clamp fixed.
  separate() {
    const { field, nx, nz, dx, dz, spec } = this;
    const stride = nx + 1, solid = new Uint8Array(field.length);
    const queue = new Uint32Array(field.length), released = [];
    for (let i = 0; i < field.length; i++) solid[i] = field[i] - this.bottom(i % stride, Math.floor(i / stride)) > 1e-6;
    let count;
    const visit = i => {
      if (!solid[i]) return;
      solid[i] = 0;
      queue[count++] = i;
    };
    for (let seed = 0; seed < field.length; seed++) {
      if (!solid[seed]) continue;
      let clamped = false, x0 = nx, z0 = nz, x1 = 0, z1 = 0;
      count = 0;
      visit(seed);
      for (let j = 0; j < count; j++) {
        const i = queue[j], x = i % stride, z = Math.floor(i / stride);
        x0 = Math.min(x0,x); x1 = Math.max(x1,x);
        z0 = Math.min(z0,z); z1 = Math.max(z1,z);
        if (!clamped && this.setup.holds(x*dx-spec.length/2, z*dz-spec.width/2)) clamped = true;
        if (x) { visit(i-1); visit(i-1+stride); }
        if (x < nx) { visit(i+1); visit(i+1-stride); }
        visit(i-stride); visit(i+stride);
      }
      if (clamped) continue;
      // Include the boundary samples where the two surfaces meet.
      x0 = Math.max(0,x0-1); x1 = Math.min(nx,x1+1);
      z0 = Math.max(0,z0-1); z1 = Math.min(nz,z1+1);
      const piece = new Block({ ...spec, length: (x1-x0)*dx, width: (z1-z0)*dz }, x1-x0, z1-z0);
      piece.field.fill(0);
      if (this.back) piece.back = new Float32Array(piece.field.length).fill(spec.height);
      for (let j = 0; j < count; j++) {
        const i = queue[j], x = i % stride, z = Math.floor(i / stride);
        piece.field[(z-z0)*(piece.nx+1) + x-x0] = field[i];
        if (this.back) piece.back[(z1-z)*(piece.nx+1) + x-x0] = this.back[(nz-z)*stride+x];
        field[i] = 0;
      }
      released.push({ stock: piece, offset: [(x0+x1-nx)*dx/2, 0, (z0+z1-nz)*dz/2] });
      this.changedSample(x0, z0);
      this.changedSample(x1, z1);
    }
    return released;
  }
}

// Integrate each cylindrical or conical segment exactly in mm³.
function holeVolume(path) {
  let volume = 0;
  for (let i = 1; i < path.length; i++) {
    const [start, a] = path[i - 1], [end, b] = path[i];
    volume += Math.PI * (end - start) * (a*a + a*b + b*b) / 3;
  }
  return volume;
}

const stepsOf = bore => bore?.steps ?? (bore ? [bore] : []);
function trimBore(bore, removed) {
  if (!bore || !removed) return bore;
  const steps = stepsOf(bore).filter(s => s.depth > removed)
    .map(s => ({ ...s, depth: s.depth - removed }));
  if (steps.length) return { ...steps[0], depth: steps.at(-1).depth, steps };
}

export class Bar extends Stock {
  constructor(spec, nx = Math.ceil(spec.length / .1)) {
    super(spec);
    this.nx = nx;
    this.dx = spec.length / this.nx;
    this.field = new Float32Array(this.nx + 1).fill(spec.diameter / 2);
  }
  // Keep the original allocation for undo and fresh stock. Only the portion
  // still held in the chuck can be reversed after a parting cut.
  get end() { return this.field[this.nx] ? this.nx : this.field.findLastIndex(r => r > 0); }
  get length() { return this.end === this.nx ? this.spec.length : this.end * this.dx; }
  get dimensions() {
    return this.end === this.nx ? this.spec : { ...this.spec, length: this.length };
  }
  flip() {
    this.field.subarray(0, this.end + 1).reverse();
    [this.bore, this.backBore] = [this.backBore, this.bore];
  }
  gripRadius(depth) {
    let r = 0;
    const last = Math.min(this.end, Math.floor(depth / this.dx));
    for (let i = 0; i <= last; i++) r = Math.max(r, this.field[i]);
    return r;
  }
  drillLimit(bit) {
    // A narrowed or grooved end may have less wall than the drill needs.
    // Stop where the point would break through the turned profile.
    let limit = bit.depth;
    const end = this.end;
    for (let i = end; i >= 0; i--) {
      const d = (end - i) * this.dx;
      if (d >= limit) break;
      if (this.field[i] <= bit.radius) limit = Math.min(limit, d + bit.point * this.field[i] / bit.radius);
    }
    return limit;
  }
  // A bore is the union of coaxial drill passes. All drills have the same
  // point angle. Keep only non-overlapping steps, widest to deepest, and
  // accept the old single-hole snapshot as a one-step bore.
  get steps() { return stepsOf(this.bore); }
  clearDepth(bit) {
    let depth = 0;
    for (const step of this.steps) {
      const reach = step.radius >= bit.radius ? step.depth : Math.min(step.point, step.depth);
      depth = Math.max(depth, reach);
    }
    return Math.min(depth, bit.depth);
  }
  boreProfile(steps = this.steps) {
    const path = [];
    for (let i = 0; i < steps.length; i++) {
      const { depth, radius, point } = steps[i];
      const next = steps[i + 1]?.radius ?? 0;
      if (!i) path.push([0, radius * Math.min(1, depth / point)]);
      if (depth > point) path.push([depth - point, radius]);
      path.push([depth - point * next / radius, next]);
    }
    return path;
  }
  // Depth runs inwards from the exposed end. For a short remnant, conical
  // drill points from opposite ends may meet between two profile vertices.
  boreWall(steps = this.steps) {
    const front = this.boreProfile(steps);
    const length = this.length;
    if (!this.backBore && (front.at(-1)?.[0] ?? 0) <= length) return front;
    const rear = stepsOf(this.backBore);
    const back = this.boreProfile(rear).reverse().map(([d, r]) => [length - d, r]);
    if (back.length && (front.at(-1)?.[0] ?? 0) <= back[0][0]) return front.concat(back);
    const depths = new Set([0, length]);
    for (const [d] of front.concat(back)) if (d > 0 && d < length) depths.add(d);
    const wall = [];
    let prev;
    for (const d of [...depths].sort((a,b) => a-b)) {
      const f = boreRadius(steps, d), b = boreRadius(rear, length - d);
      const diff = f - b;
      if (prev && prev.diff * diff < 0) {
        const t = prev.diff / (prev.diff - diff);
        wall.push([prev.d + t * (d - prev.d), prev.f + t * (f - prev.f)]);
      }
      wall.push([d, Math.max(f,b)]);
      prev = { d, f, diff };
    }
    return wall;
  }
  drill(depth, bit) {
    if (this.parted || depth <= this.clearDepth(bit) + 1e-8) return;
    const { radius, point } = bit;
    // A partially plunged cone can be narrower than its nominal diameter.
    const steps = this.steps.filter(s => s.depth > depth ||
      s.radius * Math.min(1, s.depth / s.point) > radius + 1e-9);
    steps.push({ depth, radius, point });
    steps.sort((a, b) => b.radius - a.radius);
    const volume = holeVolume(this.boreWall(steps)) - holeVolume(this.boreWall());
    if (volume <= 1e-10) return;
    this.recordPass();
    this.bore = { ...steps[0], depth: steps.at(-1).depth, steps };
    this.volume += volume;
    this.pendingChanges().bore = true;
    this.revision++;
    return { x: this.length, height: radius, point: { y: radius }, volume, drill: true };
  }
  innerRadius(x) {
    return Math.max(boreRadius(this.steps, this.length - x), boreRadius(stepsOf(this.backBore), x));
  }
  sweep(a, b, tool, probe = false) {
    const { dx, field } = this;
    const nx = this.end;
    // Between samples on the original cylinder, check the insert's leading
    // point explicitly. A bead tool leads with both corners, not its centre.
    if (probe && b.y + (tool.lead?.[1] ?? 0) < this.spec.diameter / 2 - 1e-8) {
      const full = Math.fround(this.spec.diameter / 2);
      const intact = x => field[Math.floor(x / dx)] === full && field[Math.ceil(x / dx)] === full;
      if (tool.edges ? intact(b.x + tool.lead[0])
        : tool.shape === 'bead' ? intact(b.x - tool.radius) || intact(b.x + tool.radius) : intact(b.x)) return true;
    }
    let first = -1, last;
    const lo = Math.max(0, Math.ceil((Math.min(a.x, b.x) - tool.radius) / dx - 1e-8));
    const hi = Math.min(nx, Math.floor((Math.max(a.x, b.x) + tool.radius) / dx + 1e-8));
    for (let i = lo; i <= hi; i++) {
      const inner = this.innerRadius(i * dx);
      const radius = Math.max(inner, Math.fround(envelope(i * dx - a.x, 0, b.x - a.x, 0, a.y, b.y, tool)));
      if (radius >= field[i]) continue;
      if (probe) return true;
      this.remove(i, radius, Math.PI * (field[i] ** 2 - radius ** 2) * dx * (i === 0 || i === nx ? .5 : 1), i * dx);
      this.changedSample(i);
      if (radius <= inner) {
        if (first < 0) first = i;
        last = i;
      }
    }
    if (first < 0) return;
    // Finish the entire blade sweep before splitting. The kerf becomes
    // chips. The metal beyond it, including its drilled faces, stays solid.
    const start = last + 1;
    let piece;
    if (start < nx) {
      piece = new Bar({ ...this.spec, length: (nx-start)*dx }, nx-start);
      piece.field.set(field.subarray(start, nx+1));
      piece.bore = this.bore;
      piece.backBore = trimBore(this.backBore, start*dx);
    }
    this.bore = trimBore(this.bore, (nx-first+1)*dx);
    field.fill(0, first);
    this.changes = null;
    this.parted = true;
    if (piece) return [{ stock: piece, offset: [start*dx, 0, 0] }];
  }
}

function boreRadius(steps, distance) {
  let inner = 0;
  for (const { depth, radius, point } of steps) {
    inner = Math.max(inner, radius * clamp((depth - distance) / point, 0, 1));
  }
  return inner;
}
