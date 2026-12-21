// @ts-check
// The steel jaw faces are 40 mm apart in the exported geometry.
export const simulated = __SIMULATED__;
export class Vice {
  /** @param {import('../../../engine/simulation/contracts.js').MachineDefinition<Vice>} spec */
  constructor(spec) {
    this.spec = spec;
    this.loaded = simulated;
    this.gap = this.target = 40;
  }
  get busy() { return this.gap !== this.target; }
  get minimum() { return this.loaded ? 24 : 0; }
  get clamped() { return this.loaded && this.gap === this.minimum; }
  get command() { return this.busy ? 'Stop' : this.gap === this.minimum ? 'Open jaws' : 'Close jaws'; }

  /** @param {number} gap */
  move(gap) {
    this.gap = this.target = Math.max(this.minimum, Math.min(40, gap));
  }
  toggle() {
    if (this.busy) this.stop();
    else this.target = this.gap === this.minimum ? 40 : this.minimum;
  }
  swapBlank() {
    if (simulated && !this.busy && this.gap > 24) this.loaded = !this.loaded;
  }
  /** @param {number} dt Elapsed seconds, at 8 mm/s. */
  advance(dt) {
    const d = this.target - this.gap;
    this.gap = Math.abs(d) <= 8 * dt ? this.target : this.gap + Math.sign(d) * 8 * dt;
  }
  stop() { this.target = this.gap; }
  reset() { this.move(40); }
  snapshot() { return { gap: this.gap, loaded: this.loaded }; }
  /** @param {unknown} saved */
  restore(saved) {
    if (!saved || typeof saved !== 'object' || !('gap' in saved) ||
        typeof saved.gap !== 'number' || !Number.isFinite(saved.gap)) return;
    this.loaded = simulated && 'loaded' in saved && saved.loaded === true;
    this.move(saved.gap);
  }
}

/** @satisfies {import('../../../engine/simulation/contracts.js').MachineDefinition<Vice>} */
const spec = {
  asset: '__ID__', base: 'Vice', camera: [30, 18], Model: Vice,
  axes: [{ id: 'Z', name: 'Jaw gap', limits: [0, 40], slide: { node: 'SlidingJaw', axis: 'z', sign: 1 } }],
  capabilities: { workView: 'Work view', views: ['Top'], resetHint: 'Open the jaws fully.' },
  cameras: { views: { 'Work view': { angles: [54, 33], target: [0, 72, 15], frame: [204, 132] } } },
};
export default spec;
