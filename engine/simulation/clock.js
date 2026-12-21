// The clock owns elapsed wall time. Holding it never changes the drive,
// heater targets, program cursor, or physical pause state of a machine.
export class SimulationClock {
  constructor(model) {
    this.model = model;
    this.holds = new Set();
    this.last = undefined;
  }
  get paused() { return this.holds.size > 0; }
  pause(source = 'user') {
    this.holds.add(source);
    this.last = undefined;
  }
  resume(source = 'user') {
    this.holds.delete(source);
    this.last = undefined;
  }
  get speeds() { return this.model.spec.capabilities?.speeds ?? [1]; }
  get speed() { return this.model[this.model.spec.capabilities?.speedField] ?? 1; }
  set speed(value) {
    if (!this.speeds.includes(value)) throw RangeError('Unsupported time-lapse speed');
    const key = this.model.spec.capabilities?.speedField;
    if (key) this.model[key] = value;
  }
  tick(now) {
    if (this.paused) return;
    // Discard suspended tab time. Track only consecutive busy frames.
    const elapsed = this.last === undefined ? 0 : Math.max(0, (now - this.last) / 1000);
    const model = this.model;
    if (model.spec.process) {
      // CNC interpolates its own timestamped path using model.playback.
      // Manual machines need substeps to preserve cutter contact and collisions.
      const scale = model.job ? 1 : this.speed;
      const seconds = Math.min(.08, elapsed) * scale;
      const steps = scale === 1 ? 1 : Math.max(1, Math.ceil(seconds * 60));
      for (let n = 0; n < steps; n++) model.advance(seconds / steps);
    } else {
      // Printers and lasers scale their processes internally. Keep hand
      // movement and loose objects responsive at high time-lapse speeds.
      model.advance(Math.min(elapsed, .25));
    }
    this.last = model.busy ? now : undefined;
  }
}
