import { clamp } from '../../mechanics/mechanics.js';

// A spherical contact follows the highest supporting point within one
// tip radius of the station. On each straight segment of the sampled
// profile that point is either a tangent or an endpoint.
export function ballContact(stock, station, radius) {
  const { field, dx, nx } = stock;
  const from = Math.max(0, Math.floor((station - radius) / dx));
  const to = Math.min(nx, Math.ceil((station + radius) / dx));
  let height = -Infinity;
  for (let i = from; i < to; i++) {
    const a = field[i], b = field[i + 1];
    if (!a || !b) continue;
    const slope = (b - a) / dx, left = i*dx - station;
    const offset = clamp(radius * slope / Math.hypot(1, slope), left, left + dx);
    if (Math.abs(offset) > radius) continue;
    const y = a + slope * (offset - left) + Math.sqrt(radius*radius - offset*offset) - radius;
    height = Math.max(height, y);
  }
  return Number.isFinite(height) ? height : null;
}

export class DialIndicator {
  constructor(spec) {
    this.spec = spec;
    this.reset();
  }
  reset() {
    this.active = false;
    this.collar = this.spec.post[1];
    this.station = this.reference = 0;
    this.height = this.spec.lift;
    this.returnHeight = null;
  }
  limits(stock) {
    const { jawClearance, tip } = this.spec;
    return [jawClearance, (stock?.length ?? this.spec.span) - tip];
  }
  measure(stock) {
    const surface = this.active && stock ? ballContact(stock, this.station, this.spec.tip) : null;
    const { travel, division } = this.spec;
    const raw = surface === null ? 0 : surface - this.height;
    const stroke = clamp(raw, 0, travel);
    const limit = raw >= travel - .0001;
    const contact = raw > 0 && !limit;
    const delta = Math.round((stroke - this.reference) / division) * division;
    // The diameter is inferred from the calibrated spindle centreline.
    // A ball that bridges a thin slot cannot measure the slot bottom.
    return { stroke, contact, limit, surface, delta: contact ? delta : null,
      diameter: contact ? 2 * surface : null };
  }
  deploy(stock) {
    if (this.active) return;
    this.active = true;
    const end = stock?.length ?? this.spec.span;
    this.move(stock, end / 2, this.spec.lift);
    this.touch(stock);
    this.zero(stock);
  }
  move(stock, station, height = this.height) {
    if (!Number.isFinite(station) || !Number.isFinite(height)) return;
    this.station = clamp(Math.round(station * 10) / 10, ...this.limits(stock));
    const surface = stock && ballContact(stock, this.station, this.spec.tip);
    this.height = clamp(height, Math.max(0, (surface ?? 0) - this.spec.travel), this.spec.lift);
    if (this.height !== this.spec.lift) this.returnHeight = null;
  }
  touch(stock) {
    const { surface } = this.measure(stock);
    if (surface === null) return;
    // Re-seat at the previous arm height whenever the plunger can reach.
    // Setting a fresh preload on every touch would lose the comparison.
    if (this.returnHeight !== null && surface > this.returnHeight &&
        surface - this.returnHeight < this.spec.travel - .0001) {
      this.move(stock, this.station, this.returnHeight);
      return;
    }
    // Bias the working range to span the turned section where possible.
    const floor = stock.spec.diameter / 2 - this.spec.travel + .25;
    this.move(stock, this.station, Math.max(surface - this.spec.preload, Math.min(surface - .25, floor)));
  }
  lift() {
    if (this.height !== this.spec.lift) this.returnHeight = this.height;
    this.height = this.spec.lift;
  }
  toggleProbe(stock) {
    if (this.measure(stock).stroke > 0) this.lift();
    else this.touch(stock);
  }
  zero(stock) {
    const { stroke, contact } = this.measure(stock);
    if (contact) this.reference = stroke;
  }
  setCollar(y) {
    if (Number.isFinite(y)) this.collar = clamp(y, ...this.spec.collarLimits);
  }
}
