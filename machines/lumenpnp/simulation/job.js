// @ts-check
import { clamp } from '../../../engine/mechanics/mechanics.js';
import {
  boardZ, camera, fiducials, maxX, maxY, nozzles, park, partHeight, placements, pockets, start, stripZ, travelZ,
} from './layout.js';

/** @typedef {{ x: number, y: number }} Point */
/** @typedef {Point & { z: number, angles: number[], held: (number | null)[], placed: number }} Pose */
/** @typedef {{ from: Pose, to: Pose, time: number, end: number, action: string, stage: string,
 *              active: number | null, last: boolean }} Move */

// OpenPnP coordinates track the down-looking camera. Both nozzles use the
// same Z belt, so for every mm N1 travels down, N2 travels up one mm.
/** @param {Point} origin @param {number} placed */
function plan({ x, y }, placed) {
  /** @type {Pose} */
  const initial = { x, y, z: travelZ, angles: [0, 0], held: [null, null], placed };
  /** @type {Move[]} */
  const moves = [];
  let pose = initial, time = 0;

  /** @param {string} action @param {string} stage @param {Point} target
   *  @param {number | null} active */
  function visit(action, stage, target, active = null, index = 0) {
    /** @param {number} seconds @param {Partial<Pose>} changes */
    function move(seconds, changes) {
      const to = { ...pose, ...changes };
      moves.push({ from: pose, to, time, end: time + seconds, action, stage, active, last: false });
      time += seconds;
      pose = to;
    }
    const offset = active === null ? { x: 0, y: 0 } : nozzles[active];
    const x = target.x - offset.x, y = target.y - offset.y;
    const distance = Math.hypot(x - pose.x, y - pose.y);
    const angles = pose.angles.slice();
    if (action === 'pick' && active !== null) angles[active] = 0;
    if (action === 'park') angles.fill(0);
    // Ease in and out, leaving enough time to see short transfers and contact.
    move(Math.max(.16, distance / 180, Math.sqrt(.003 * distance)), { x, y, angles });
    if (active === null) {
      if (action === 'locate') move(.24, {});
    } else if (action === 'align') {
      const corrected = angles.slice();
      corrected[active] = placements[index].angle;
      move(.36, { angles: corrected });
    } else {
      const picking = action === 'pick';
      const contact = (picking ? stripZ : boardZ) + partHeight;
      const held = pose.held.slice();
      held[active] = picking ? index : null;
      move(.22, { z: active === 0 ? contact : 2 * travelZ - contact });
      // Change ownership only at the bottom of the stroke.
      move(.1, { held, placed: pose.placed + (picking ? 0 : 1) });
      move(.22, { z: travelZ });
    }
    moves[moves.length - 1].last = true;
  }

  if (placed < placements.length) {
    fiducials.forEach((point, i) => visit('locate', `Locate fiducial ${i + 1} of ${fiducials.length}`, point));
    for (let first = placed; first < placements.length; first += nozzles.length) {
      const batch = placements.slice(first, first + nozzles.length);
      batch.forEach(({ ref }, n) => visit('pick', `N${n + 1} · Pick ${ref}`, pockets[first + n], n, first + n));
      batch.forEach(({ ref }, n) => visit('align', `N${n + 1} · Align ${ref}`, camera, n, first + n));
      batch.forEach((part, n) => visit('place', `N${n + 1} · Place ${part.ref}`, part, n, first + n));
    }
    visit('park', 'Park the head', park);
  }
  return { initial, moves, duration: time };
}

// Sample an absolute time so stepping, time-lapse and restoring a session
// all cross the same pick and release boundaries, even on slow frames.
/** @param {Move} move @param {number} elapsed */
function sample({ from, to, time, end }, elapsed) {
  if (elapsed >= end) return to;
  const t = (elapsed - time) / (end - time);
  const eased = t * t * (3 - 2 * t);
  /** @param {number} a @param {number} b */
  const mix = (a, b) => a + (b - a) * eased;
  return {
    ...from, x: mix(from.x, to.x), y: mix(from.y, to.y), z: mix(from.z, to.z),
    angles: from.angles.map((angle, i) => mix(angle, to.angles[i])),
  };
}

export class LumenPnP {
  /** @param {import('../../../engine/simulation/contracts.js').MachineDefinition<LumenPnP>} spec */
  constructor(spec) {
    this.spec = spec;
    this.timeScale = 1;
    this.running = this.locked = false;
    this.elapsed = this.until = 0;
    this.job = plan(start, 0);
    this.pose = this.job.initial;
    /** @type {number[]} */
    this.history = [];
  }
  get busy() { return this.running; }
  get x() { return this.pose.x; }
  get y() { return this.pose.y; }
  get z() { return this.pose.z; }
  get held() { return this.pose.held; }
  get angles() { return this.pose.angles; }
  get placed() { return this.pose.placed; }
  get complete() { return !this.locked && this.placed === placements.length; }
  get remaining() { return this.job.duration - this.elapsed; }
  get progress() {
    if (!this.job.duration) return 1;
    const done = this.job.initial.placed / placements.length;
    return done + (1 - done) * this.elapsed / this.job.duration;
  }
  get current() {
    if (this.locked) return this.job.moves.find(move => this.elapsed <= move.end);
  }
  get action() { return this.current?.action ?? null; }
  get active() { return this.current?.active ?? null; }
  get stage() {
    return this.current?.stage ?? (this.complete ? 'Board complete' : `Ready to place ${placements[this.placed].ref}`);
  }

  toggle() {
    if (this.complete) return;
    this.locked = true;
    this.running = !this.running;
    this.until = this.job.duration;
  }
  step() {
    if (this.running || this.complete) return;
    const next = this.job.moves.find(move => move.last && move.end > this.elapsed);
    if (!next) return;
    this.until = next.end;
    this.running = this.locked = true;
  }
  /** @param {number} dt */
  advance(dt) {
    if (!this.running || !(dt > 0)) return;
    this.elapsed = Math.min(this.until, this.elapsed + dt * this.timeScale);
    const move = this.current;
    if (move) this.pose = sample(move, this.elapsed);
    if (this.elapsed === this.job.duration) this.endJob();
    else if (this.elapsed === this.until) this.running = false;
  }

  /** @param {Point} origin @param {number} placed */
  prepare(origin, placed) {
    this.job = plan(origin, placed);
    this.pose = this.job.initial;
    this.elapsed = this.until = 0;
    this.running = this.locked = false;
  }
  /** @param {number} dx @param {number} dy */
  jog(dx, dy) {
    if (this.locked || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.prepare({ x: clamp(this.x + dx, 0, maxX), y: clamp(this.y + dy, 0, maxY) }, this.placed);
  }
  // The workshop calls stop() on navigation before saving the tab.
  // Keep the exact in-flight pose until the operator explicitly ends a job.
  stop() { this.running = false; }
  endJob() {
    if (!this.locked) return;
    // The populated prefix is the entire material state between runs.
    // Stopping recycles any parts still on the nozzles to their pockets.
    if (this.placed !== this.job.initial.placed) this.history.push(this.job.initial.placed);
    this.prepare(this.pose, this.placed);
  }
  reset() {
    this.endJob();
    this.timeScale = 1;
    this.prepare(start, this.placed);
  }
  resetMaterial() {
    if (this.locked || !this.placed) return;
    this.history.push(this.placed);
    this.prepare(this.pose, 0);
  }
  get undoReason() {
    if (this.locked) return 'Stop the job first';
    return this.history.length ? '' : 'No material change to undo';
  }
  get canUndo() { return !this.undoReason; }
  undo() {
    if (!this.canUndo) return false;
    this.prepare(this.pose, this.history.pop() ?? 0);
    return true;
  }

  snapshot() {
    const { x, y, placed } = this.job.initial;
    return { version: 1, x, y, placed, timeScale: this.timeScale, elapsed: this.elapsed,
      locked: this.locked, history: this.history.slice() };
  }
  /** @param {ReturnType<LumenPnP['snapshot']>} saved */
  restore(saved) {
    if (saved == null) return;
    if (saved.version !== 1) throw Error('Unknown LumenPnP save version');
    const { x, y, placed, timeScale, locked, elapsed, history } = saved;
    /** @param {number} count */
    const valid = count => Number.isInteger(count) && count >= 0 && count <= placements.length;
    if (![x, y, elapsed].every(Number.isFinite) || x < 0 || x > maxX || y < 0 || y > maxY ||
        typeof locked !== 'boolean' || (!locked && elapsed !== 0) || !valid(placed) ||
        !Array.isArray(history) || !history.every(valid) ||
        !(this.spec.capabilities.speeds ?? [1]).includes(timeScale)) throw Error('Invalid LumenPnP save');
    this.prepare({ x, y }, placed);
    this.timeScale = timeScale;
    this.history = history.slice();
    if (locked) {
      if (!(elapsed >= 0 && elapsed < this.job.duration)) throw Error('Invalid LumenPnP run time');
      this.elapsed = elapsed;
      this.locked = true;
      const move = this.current;
      if (move) this.pose = sample(move, elapsed);
    }
  }
}
