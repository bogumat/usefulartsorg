import { Actuator, Axis, tau } from './mechanics.js';

// A time-lapse of a fluted vase. Each visible turn represents a band of
// layers. One path drives both the nozzle position and deposited mesh.
export const around = 96;
export const segments = 36 * around;
const stepTime = 1 / around;
export function printPoint(step) {
  const phase = Math.max(0, step) / segments, angle = tau * step / around;
  const radius = 38 + 10 * Math.sin(phase * tau) + 4 * Math.cos(7 * angle - 12 * phase);
  return {
    x: radius * Math.cos(angle),
    y: radius * Math.sin(angle),
    z: Math.max(0, step / around * 2.4),
  };
}

export class Printer {
  constructor(spec) {
    this.spec = spec;
    this.axes = Object.fromEntries(spec.axes.map(axis => [axis.id, new Axis(axis)]));
    this.lid = new Actuator(spec.ams.lid);
    this.ams = true;
    this.slot = 3;
    this.jogSize = 10;
    this.clear();
  }
  get busy() { return this.printing || this.lid.moving; }
  get done() { return this.layers.length === segments; }
  get feed() { return this.ams ? this.slot : 0; }
  setAms(enabled) {
    this.stop();
    this.ams = enabled;
    if (!enabled) this.lid.set(0);
  }
  move(id, position) {
    if (this.printing) return;
    // Stop the nozzle above the part, including during manual positioning.
    const height = printPoint(this.layers.length).z;
    this.axes[id].moveTo(id === 'Z' ? Math.max(position, height) : position);
  }
  jog(id, direction) { this.move(id, this.axes[id].position + direction * this.jogSize); }
  command(id, position) { this.move(id, position); }
  stop() { this.printing = false; }
  reset() {
    this.lid.set(0);
    this.park();
  }
  park() {
    this.stop();
    for (const axis of Object.values(this.axes)) axis.moveTo(axis.spec.initial);
  }
  clear() {
    this.layers = [];
    this.elapsed = 0;
    this.reset();
  }
  followPath() {
    const { x, y, z } = printPoint(this.layers.length);
    const { X, Y, Z } = this.axes;
    X.moveTo(128 + x);
    Y.moveTo(128 + y);
    Z.moveTo(z);
  }
  toggle() {
    if (this.done) return;
    this.printing = !this.printing;
    if (this.printing) this.followPath();
  }
  advance(dt) {
    this.lid.advance(dt);
    if (!this.printing) return;
    this.elapsed += dt;
    const next = Math.min(segments, Math.floor(this.elapsed / stepTime));
    while (this.layers.length < next) this.layers.push(this.feed);
    this.followPath();
    if (this.done) this.park();
  }
  snapshot() {
    return { ams: this.ams, lid: this.lid.target, slot: this.slot, jog: this.jogSize,
      position: Object.values(this.axes).map(axis => axis.position), layers: this.layers.join('') };
  }
  restore(saved) {
    if (!saved || typeof saved.layers !== 'string' || saved.layers.length > segments
      || /[^0-3]/.test(saved.layers) || !Number.isInteger(saved.slot) || !this.spec.ams.slots[saved.slot]) return;
    this.layers = Array.from(saved.layers, Number);
    this.elapsed = this.layers.length * stepTime;
    this.slot = saved.slot;
    if ([.1, 1, 10].includes(saved.jog)) this.jogSize = saved.jog;
    this.lid.set(saved.lid);
    this.setAms(saved.ams !== false);
    this.spec.axes.forEach(({ id }, i) => this.move(id, saved.position?.[i]));
  }
}
