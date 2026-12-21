import { clamp } from '../../mechanics/mechanics.js';

// Millimetres in the table frame (+x right, +z towards the operator).
// The four studs slide independently in the two longitudinal T-slots.
const slot = 19.05, studLimit = 140, standOff = 12, toeReach = 19.5;
export class MillSetup {
  constructor({ length, width }) {
    this.half = length / 2;
    this.travel = studLimit - this.half - standOff;
    // Keep at least 2 mm of each 12 mm wide toe over the block.
    this.crossTravel = width / 2 - slot + 4;
    this.x = this.z = this.revision = 0;
    this.clamps = [];
    for (const side of [-1, 1]) for (const row of [-1, 1]) {
      this.clamps.push({ side, x: side * (this.half + standOff), z: row * slot });
    }
  }
  reset() {
    this.x = this.z = 0;
    for (const stud of this.clamps) stud.x = stud.side * (this.half + standOff);
    this.revision++;
  }
  moveClamp(stud, x) {
    if (!Number.isFinite(x) || !this.clamps.includes(stud)) return;
    const { side } = stud;
    const edge = side * this.x + this.half;
    const next = side * clamp(side * x, edge + 6, studLimit);
    if (stud.x === next) return;
    stud.x = next;
    this.revision++;
  }
  move(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    x = clamp(x, -this.travel, this.travel);
    z = clamp(z, -this.crossTravel, this.crossTravel);
    if (this.x === x && this.z === z) return;
    this.x = x;
    this.z = z;
    this.revision++;
    // A sliding block pushes loose studs in its way, leaving the others put.
    for (const stud of this.clamps) this.moveClamp(stud, stud.x);
  }
  seat() {
    for (const stud of this.clamps) {
      const edge = this.x + stud.side * this.half;
      if ((stud.x - edge) * stud.side > toeReach - 2) {
        this.moveClamp(stud, edge + stud.side * standOff);
      }
    }
  }
  holds(x, z) {
    for (const stud of this.clamps) {
      const inward = (stud.x - this.x - x) * stud.side;
      if (inward < toeReach && inward > 9 && Math.abs(z + this.z - stud.z) < 6) return true;
    }
    return false;
  }
}

// Expand each strap and step block by the cutter radius. The empty collet
// is wider but sits 31.1 mm above the cutting point. Machine Y opposes Z
// in the table frame. Include the swing of the raised straps when open.
export function clampLimits(setup, height, cutter, clearance, open = 0) {
  const radius = cutter?.radius ?? 11.2;
  const angle = open * 1.24;
  const reach = 20.7 * Math.cos(angle) + 7.05 * Math.sin(angle) + radius;
  const width = 7.05 * Math.cos(angle) + 21.5 * Math.sin(angle) + radius;
  const z = height + 16.6 - clearance - (cutter ? 0 : 31.1);
  return setup.clamps.map(({ x, z: row, side }) => ({
    left: x - (side < 0 ? 25 + radius : reach), right: x + (side > 0 ? 25 + radius : reach),
    front: -row - width, back: -row + width, z,
  }));
}

// Clip the entire move, including a diagonal whose endpoints are clear.
export function crossesClamp(a, b, limits) {
  return limits.some(({ left, right, front, back, z }) => {
    if (Math.min(a.Z, b.Z) >= z) return false;
    let lo = 0, hi = 1;
    function inside(p, q, limit) {
      if (p === q) return p >= limit;
      const t = (limit - p) / (q - p);
      if (p < q) lo = Math.max(lo, t);
      else hi = Math.min(hi, t);
      return hi >= lo;
    }
    return inside(a.X, b.X, left) && inside(-a.X, -b.X, -right)
      && inside(a.Y, b.Y, front) && inside(-a.Y, -b.Y, -back) && inside(-a.Z, -b.Z, -z);
  });
}
