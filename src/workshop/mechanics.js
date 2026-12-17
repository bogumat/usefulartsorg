// Distances are mm, time is seconds, rotations are radians. Only the model
// bindings convert millimetres to glTF metres. A display zero never moves a part.
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const tau = Math.PI * 2;
export const mm = 0.001;

export class Axis {
  constructor(spec) {
    this.spec = spec;
    if (!(spec.pitch > 0 && Number.isInteger(spec.divisions) && spec.divisions > 0
      && spec.limits[0] < spec.limits[1])) throw Error('Invalid leadscrew: ' + spec.id);
    this.resolution = spec.divisions;
    this.quantum = spec.pitch / this.resolution;
    this.stride = 1;
    this.minTicks = Math.ceil(spec.limits[0] / this.quantum - 1e-9);
    this.maxTicks = Math.floor(spec.limits[1] / this.quantum + 1e-9);
    this.ticks = this.datum = 0;
  }
  get position() { return this.ticks * this.quantum; }
  get reading() { return (this.ticks - this.datum) * this.quantum; }
  display(inches) { return (this.reading / (inches ? 25.4 : 1)).toFixed(inches ? 4 : 3); }
  get angle() { return this.ticks / this.resolution * tau; }
  get increment() { return this.stride * this.quantum; }
  ticksAt(position, stride = this.stride) {
    if (!Number.isFinite(position)) return this.ticks;
    // After removing a motor, the dial can sit between two graduations.
    // Preserve that offset when turning it by hand.
    const offset = this.ticks % stride;
    const next = offset + Math.round((position / this.quantum - offset) / stride) * stride;
    return clamp(next, this.minTicks, this.maxTicks);
  }
  moveTo(position, stride = this.stride) {
    this.ticks = this.ticksAt(position, stride);
  }
  zero() { this.datum = this.ticks; }
}

// Keep one integer coordinate for the screw, even with the motor removed.
// A manual division on the inch Sherline spans four full motor steps.
export class Stepper {
  constructor(axis, steps) {
    const ratio = steps / axis.spec.divisions;
    if (!Number.isInteger(ratio) || ratio < 1) throw Error('Incompatible stepper resolution');
    this.axis = axis;
    this.ratio = axis.stride = ratio;
    axis.resolution = steps;
    axis.quantum = axis.spec.pitch / steps;
    axis.minTicks *= ratio;
    axis.maxTicks *= ratio;
    axis.ticks *= ratio;
    axis.datum *= ratio;
    this.stop();
  }
  get moving() { return this.target !== null; }
  setEnabled(enabled) {
    this.stop();
    this.axis.stride = enabled ? 1 : this.ratio;
  }
  stop() { this.target = null; this.fraction = 0; this.jogDirection = 0; }
  command(position, jogDirection = 0) {
    const { minTicks, maxTicks, quantum, ticks } = this.axis;
    if (!Number.isFinite(position)) return;
    const goal = clamp(Math.round(position / quantum), minTicks, maxTicks);
    this.target = goal === ticks ? null : goal;
    this.jogDirection = jogDirection;
    this.fraction = 0;
  }
  advance(dt, mmPerMinute, move) {
    if (!this.moving) return;
    const { ticks, quantum } = this.axis;
    const steps = this.fraction + dt * mmPerMinute / (60 * quantum);
    const whole = Math.floor(steps);
    this.fraction = steps - whole;
    if (!whole) return;
    const next = ticks + clamp(this.target - ticks, -whole, whole);
    move(next * quantum);
    if (this.axis.ticks !== next || this.axis.ticks === this.target) this.stop();
  }
}

export class Motor {
  constructor(spec) {
    if (!!spec.range === !!spec.speeds || !Number.isFinite(spec.initial) || !(spec.rise > 0 && spec.coast > 0)
      || (spec.speeds ? !spec.speeds.length || !spec.speeds.every(n => n > 0) : !(spec.range[0] > 0 && spec.range[0] <= spec.range[1])))
      throw Error('Invalid motor: ' + spec.id);
    this.spec = spec;
    this.enabled = false;
    this.rpm = this.angle = 0;
    this.setSpeed(spec.initial);
  }
  setSpeed(value) {
    if (!Number.isFinite(value)) return;
    const { speeds, range } = this.spec;
    this.target = speeds
      ? speeds.reduce((best, n) => Math.abs(value - n) < Math.abs(value - best) ? n : best)
      : clamp(Math.round(value), ...range);
  }
  // The target also remembers the selected winding while the rocker is off.
  get belt() {
    return this.spec.belts?.find(b => b.slow === this.target || b.fast === this.target);
  }
  get setting() {
    const belt = this.belt;
    return belt ? (this.target === belt.slow ? 'slow' : 'fast') : 'on';
  }
  get mode() { return this.enabled ? this.setting : 'off'; }
  setBelt(name) {
    const belt = this.spec.belts?.find(b => b.name === name);
    if (belt && !this.enabled && !this.rpm) this.setSpeed(belt[this.setting]);
  }
  setMode(mode) {
    if (mode !== 'off' && mode !== 'on') {
      if (!this.belt || !['slow', 'fast'].includes(mode)) throw Error('Invalid motor mode');
      this.setSpeed(this.belt[mode]);
    }
    this.enabled = mode !== 'off';
  }
  stop() { this.enabled = false; this.rpm = 0; }
  // A separated part inherits the same visible shaft rate as the chuck.
  get visualSpeed() {
    const reference = this.belt?.fast ?? this.rpm;
    return reference ? tau * this.rpm * Math.min(1/60, (1.6 + reference/850) / reference) : 0;
  }
  advance(dt) {
    const goal = this.enabled ? this.target : 0;
    this.rpm += (goal - this.rpm) * (1 - Math.exp(-dt / (this.enabled ? this.spec.rise : this.spec.coast)));
    if (Math.abs(this.rpm - goal) < 0.5) this.rpm = goal;
    this.angle = (this.angle + this.visualSpeed * dt) % tau;
  }
}

// A normalised actuator can drive several links, e.g. two hinged leaves or three jaws.
export class Actuator {
  constructor(spec) {
    this.spec = spec;
    this.value = this.target = spec.initial;
  }
  set(value, animate = false) {
    if (!Number.isFinite(value)) return;
    this.target = clamp(value, 0, 1);
    if (!animate) this.value = this.target;
  }
  get moving() { return this.value !== this.target; }
  advance(dt) {
    const step = dt / this.spec.duration;
    this.value = Math.abs(this.target - this.value) <= step ? this.target : this.value + Math.sign(this.target - this.value) * step;
  }
}

// A hand-positioned slide has no leadscrew or display datum. Its clamp
// moves separately, so a wheel fitted to the slide can still turn in place.
export class ClampedSlide {
  constructor(spec) {
    this.spec = spec;
    this.clamp = new Actuator({ initial: 0, duration: spec.bolt.duration });
    this.reset();
  }
  get released() { return this.clamp.target === 1; }
  get secured() { return !this.released && !this.clamp.moving; }
  get offset() { return this.position - this.spec.initial; }
  get reach() { return (this.tool?.length ?? 0) + (this.bit?.length ?? 0); }
  limits(axes, blank) {
    // With the point inside a bore, sliding the base may withdraw it, but
    // only the feed screw can advance it further.
    return [Math.min(this.position, this.minimum(axes, blank)), this.spec.limits[1]];
  }
  minimum(axes, blank) {
    const [min] = this.spec.limits;
    const stop = Math.max(min, this.spec.minimum?.(axes, blank, this) ?? min);
    // Keep the displayed tenth of a millimetre on the safe side of contact.
    return Math.ceil(stop * 10 - 1e-8) / 10;
  }
  moveTo(position, axes, blank) {
    if (!this.released || !Number.isFinite(position)) return;
    this.position = clamp(Math.round(position * 10) / 10, ...this.limits(axes, blank));
  }
  reset() {
    this.clamp.set(0);
    this.position = this.spec.initial;
    this.tool = this.bit = null;
  }
}

export const travel = (node, axis, sign = 1) => ({ node, axis, sign });
export const rotation = (node, axis, sign = 1) => ({ node, axis, sign });
export function leadscrew(id, name, limits, pitch, slide, wheel, divisions = 50) {
  return { id, name, limits, pitch, divisions, slide, wheel, clockwise: -wheel.sign };
}
export function spindle(spec) {
  return { id: 'spindle', name: 'Spindle', rise: .122, coast: .159, ...spec };
}
export function twoSpeedSpindle({ belts, ...spec }) {
  const speeds = belts.flatMap(b => [b.slow, b.fast]);
  if (!belts.length || new Set(speeds).size !== speeds.length || !speeds.includes(spec.initial)
    || belts.some(b => !b.name || !(b.slow > 0 && b.slow < b.fast))) throw Error('Invalid belt speed pairs');
  const positions = [
    { mode: 'slow', label: 'Slow', mark: 'I' },
    { mode: 'off', label: 'Off', mark: '0' },
    { mode: 'fast', label: 'Fast', mark: 'II' },
  ];
  return spindle({ ...spec, belts, speeds, positions });
}
export function hinge(id, name, links, drag = [0, 1]) {
  return { id, name, links, drag, duration: .68, initial: 1 };
}
export function leaf(node, axis, degrees, start = 0, end = 1) {
  return { node, axis, angle: fraction => degrees * tau / 360 * clamp((fraction - start) / (end - start), 0, 1) };
}
