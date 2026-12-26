// @ts-check
import { clamp } from '../../../engine/mechanics/mechanics.js';
import { boards } from './boards.js';
import { InsetLayout } from './insets.js';
import {
  boardZ, camera, maxX, maxY, nozzles, park, start, stripZ, travelZ,
} from './layout.js';

/** @typedef {keyof typeof boards} BoardId */
/** @typedef {{ placed: number, history: number[] }} Material */
/** @typedef {{ x: number, y: number }} Point */
/** @typedef {Point & { elapsed: number, locked: boolean, timeScale: number }} Session */
/** @typedef {Session & { version: 2 | 3, pulseRevision?: 'B', boardId: BoardId, materials: Record<BoardId, Material> }} Save */
/** @typedef {Point & { z: number, angles: number[], held: (number | null)[],
 *                     placed: number, indexed: number, pickIndex: number }} Pose */
/** @typedef {{ from: Pose, to: Pose, time: number, end: number, action: string, stage: string,
 *              active: number | null, last: boolean, descent?: number }} Move */

/** @param {unknown} id @returns {id is BoardId} */
const isBoard = id => typeof id === 'string' && Object.hasOwn(boards, id);

/** @param {Point} point */
const inTravel = ({ x, y }) => Number.isFinite(x) && x >= 0 && x <= maxX &&
  Number.isFinite(y) && y >= 0 && y <= maxY;

// Nominal TLC555 half-periods are ln(2) × RC. Both timing caps are 1 µF.
const halfPeriod = new Map();
for (const n of [11, 12, 1, 5, 6, 7]) halfPeriod.set('LED' + n, Math.LN2 * .68);
for (const n of [2, 3, 4, 8, 9, 10]) halfPeriod.set('LED' + n, Math.LN2);

// Each lane advances only on its own picks in the ordered Pulse job.
const feeds = boards.pulse.lanes.map(({ type, pitch }) => ({
  type, pitch, picks: boards.pulse.placements.flatMap((p, i) => p.type === type ? [i] : []),
}));

// V2 jobs picked from six stationary strips on the deck.
/** @param {number} index */
function oldPocket(index) {
  const i = feeds.findIndex(lane => lane.type === boards.pulse.placements[index].type);
  return { x: [340, 352, 364, 376, 388, 403][i], y: 252 - boards.pulse.pockets[index].offset };
}

// Older Pulse saves used an illustrative 40-part board. Recover the
// original travel times for moved targets before continuing on Rev B.
function originalPulse() {
  const { board, placements } = boards.pulse;
  /** @type {Record<string, number[]>} */
  const old = {
    C1: [-12, 0], C2: [12, 0], C3: [-7, 9], C4: [-7, -9], C5: [7, 9], C6: [7, -9],
    Q1: [-33, 17], Q2: [-33, -17], Q3: [33, 17], Q4: [33, -17],
    D1: [-33, 6], D2: [-33, -6], D3: [33, 6], D4: [33, -6],
  };
  return placements.slice(0, 40).map(p => {
    const pos = old[p.ref];
    return pos ? { ...p, x: board.x + pos[0], y: board.y + pos[1] } : p;
  });
}

// OpenPnP coordinates track the down-looking camera. Both nozzles use the
// same Z belt, so for every mm N1 travels down, N2 travels up one mm.
/** @param {Point} origin @param {number} placed @param {BoardId} boardId */
function plan({ x, y }, placed, boardId, priorVersion = 0) {
  const { fiducials, pockets, lanes } = boards[boardId];
  const placements = priorVersion ? originalPulse() : boards[boardId].placements;
  const oldStrips = priorVersion === 2;
  /** @type {Pose} */
  const initial = { x, y, z: travelZ, angles: [0, 0], held: [null, null], placed, indexed: placed, pickIndex: placed };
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
    if (!inTravel({ x, y })) throw Error('Outside LumenPnP travel at ' + stage);
    const distance = Math.hypot(x - pose.x, y - pose.y);
    const angles = pose.angles.slice();
    if (action === 'pick' && active !== null) angles[active] = 0;
    if (action === 'park') angles.fill(0);
    // Ease in and out, leaving enough time to see short transfers and contact.
    const pickIndex = action === 'pick' ? index : pose.pickIndex;
    move(Math.max(.16, distance / 180, Math.sqrt(.003 * distance)), { x, y, angles, pickIndex });
    const arrival = time;
    if (active === null) {
      if (action === 'locate') move(.24, {});
    } else if (action === 'align') {
      const corrected = angles.slice();
      corrected[active] = placements[index].angle;
      move(.36, { angles: corrected });
    } else {
      const picking = action === 'pick';
      const lane = lanes.find(lane => lane.type === placements[index].type);
      if (!lane || !(lane.height > 0 && stripZ + lane.height < travelZ)) {
        throw Error('Invalid feeder height for ' + placements[index].ref);
      }
      const contact = (picking ? stripZ : boardZ) + lane.height;
      const held = pose.held.slice();
      held[active] = picking ? index : null;
      move(.22, { z: active === 0 ? contact : 2 * travelZ - contact });
      // Change ownership only at the bottom of the stroke.
      move(.1, { held, placed: pose.placed + (picking ? 0 : 1) });
      move(.22, { z: travelZ });
      // Keep indexing inside the pick step, after the tip clears the tape.
      if (picking && boardId === 'pulse') move(oldStrips ? 0 : .55, { indexed: index + 1 });
    }
    const last = moves[moves.length - 1];
    last.last = true;
    if (action === 'pick') last.descent = arrival;
  }

  if (placed < placements.length) {
    fiducials.forEach((point, i) => visit('locate', `Locate fiducial ${i + 1} of ${fiducials.length}`, point));
    for (let first = placed; first < placements.length;) {
      // Resume a split Pulse pair with its original tip so the larger ICs
      // stay on N1. The practice strip can restart on either tip.
      const offset = boardId === 'pulse' ? first % nozzles.length : 0;
      const batch = placements.slice(first, first + nozzles.length - offset)
        .map((part, i) => ({ part, index: first + i, n: offset + i }));
      batch.forEach(({ part, index, n }) => visit('pick', `N${n + 1} · Pick ${part.ref}`,
        oldStrips ? oldPocket(index) : pockets[index], n, index));
      batch.forEach(({ part, index, n }) => visit('align', `N${n + 1} · Align ${part.ref}`, camera, n, index));
      batch.forEach(({ part, index, n }) => visit('place', `N${n + 1} · Place ${part.ref}`, part, n, index));
      first += batch.length;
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
    indexed: mix(from.indexed, to.indexed), pickIndex: to.pickIndex,
    angles: from.angles.map((angle, i) => mix(angle, to.angles[i])),
  };
}

export class LumenPnP {
  /** @param {import('../../../engine/simulation/contracts.js').MachineDefinition<LumenPnP>} spec */
  constructor(spec) {
    this.spec = spec;
    this.timeScale = 1;
    this.cameraZoom = 2;
    this.downZoom = 1;
    this.insets = new InsetLayout();
    this.feedsByDefault = true;
    /** @type {boolean | undefined} */
    this.feedPreference = undefined;
    this.running = this.locked = false;
    /** @type {number | null} */
    this.testTime = null;
    this.elapsed = this.until = 0;
    this.inspectFrom = Infinity;
    /** @type {BoardId} */
    this.boardId = 'practice';
    /** @type {Record<BoardId, Material>} */
    this.materials = { practice: { placed: 0, history: [] }, pulse: { placed: 0, history: [] } };
    this.job = plan(start, 0, this.boardId);
    this.pose = this.job.initial;
  }
  get board() { return boards[this.boardId]; }
  get showFeeds() { return this.feedPreference ?? this.feedsByDefault; }
  set showFeeds(value) { this.feedPreference = value; }
  get history() { return this.materials[this.boardId].history; }
  // Both boards stay mounted. Only the selected job can have parts in flight.
  /** @param {string} id */
  countFor(id) {
    if (!isBoard(id)) return 0;
    return id === this.boardId ? this.placed : this.materials[id].placed;
  }
  /** @param {string} id */
  selectBoard(id) {
    if (this.locked || !isBoard(id)) return false;
    if (id !== this.boardId) this.prepare(this.pose, this.materials[id].placed, id);
    return true;
  }
  get busy() { return this.running || this.testing; }
  get testing() { return this.testTime !== null; }
  toggleTest() {
    if (this.boardId === 'pulse' && this.complete) this.testTime = this.testing ? null : 0;
  }
  /** @param {string} ref */
  lit(ref) {
    const half = halfPeriod.get(ref);
    return this.testTime !== null && half !== undefined && Math.floor(this.testTime / half) % 2 === 0;
  }
  get x() { return this.pose.x; }
  get y() { return this.pose.y; }
  get z() { return this.pose.z; }
  get held() { return this.pose.held; }
  get angles() { return this.pose.angles; }
  get placed() { return this.pose.placed; }
  // Follow the approaching pick, then keep that lane in view until the next.
  get pickIndex() {
    const index = this.boardId === 'pulse' ? this.pose.pickIndex : this.materials.pulse.placed;
    return Math.min(index, boards.pulse.placements.length - 1);
  }
  get feeding() {
    const { indexed } = this.pose;
    return Number.isInteger(indexed) ? null : boards.pulse.placements[Math.floor(indexed)].type;
  }
  /** @param {string} type */
  feedDistance(type) {
    const indexed = this.boardId === 'pulse' ? this.pose.indexed : this.materials.pulse.placed;
    const lane = feeds.find(f => f.type === type);
    return lane ? lane.pitch * lane.picks.reduce((n, i) => n + clamp(indexed - i, 0, 1), 0) : 0;
  }
  get complete() { return !this.locked && this.placed === this.board.placements.length; }
  get remaining() { return this.job.duration - this.elapsed; }
  get progress() {
    if (!this.job.duration) return 1;
    const done = this.job.initial.placed / this.board.placements.length;
    return done + (1 - done) * this.elapsed / this.job.duration;
  }
  get current() {
    if (this.locked) return this.job.moves.find(move => this.elapsed <= move.end);
  }
  get action() { return this.current?.action ?? null; }
  get active() { return this.current?.active ?? null; }
  get stage() {
    if (this.testing) return 'LED test · 1×';
    const next = this.board.placements[this.placed];
    return this.current?.stage ?? (next ? `Ready to place ${next.ref}` : 'Board complete');
  }

  toggle() {
    if (this.complete) return;
    this.locked = true;
    this.running = !this.running;
    this.until = this.job.duration;
    this.inspectFrom = Infinity;
  }
  /** @param {string} [action] */
  nextMove(action) {
    if (this.running) return;
    return this.job.moves.find(move => move.last && move.end > this.elapsed &&
      (!action || move.action === action));
  }
  /** @param {string} [action] */
  runTo(action) {
    const next = this.nextMove(action);
    if (!next) return false;
    this.until = next.end;
    this.inspectFrom = action === 'pick' ? next.descent ?? Infinity : Infinity;
    this.running = this.locked = true;
    return true;
  }
  step() { return this.runTo(); }
  get canLocate() { return !!this.nextMove('locate'); }
  nextFiducial() { return this.runTo('locate'); }
  get canPick() { return !!this.nextMove('pick'); }
  nextPick() { return this.runTo('pick'); }
  get canAlign() { return !!this.nextMove('align'); }
  nextAlignment() { return this.runTo('align'); }
  /** @param {number} dt */
  advance(dt) {
    if (!(dt > 0)) return;
    if (this.testTime !== null) {
      this.testTime += dt; // Test the finished circuit at 1× regardless of placement time-lapse.
      return;
    }
    if (!this.running) return;
    // Next pick uses time-lapse up to descent, then shows the contact and
    // feed at 1×. Split a frame crossing that boundary in real seconds.
    let delta = dt * this.timeScale;
    if (this.inspectFrom < this.until && this.timeScale > 1) {
      const fast = Math.min(dt, Math.max(0, this.inspectFrom - this.elapsed) / this.timeScale);
      delta = fast * this.timeScale + (dt - fast);
    }
    this.elapsed = Math.min(this.until, this.elapsed + delta);
    const move = this.current;
    if (move) this.pose = sample(move, this.elapsed);
    if (this.elapsed === this.job.duration) this.endJob();
    else if (this.elapsed === this.until) this.running = false;
  }

  /** @param {Point} origin @param {number} placed @param {BoardId} boardId */
  prepare(origin, placed, boardId = this.boardId, elapsed = 0, locked = false) {
    const job = plan(origin, placed, boardId);
    if (locked && !(elapsed >= 0 && elapsed < job.duration)) throw Error('Invalid LumenPnP run time');
    this.testTime = null;
    this.boardId = boardId;
    this.materials[boardId].placed = placed;
    this.job = job;
    this.elapsed = elapsed;
    this.until = 0;
    this.running = false;
    this.locked = locked;
    const move = this.current;
    this.pose = move ? sample(move, elapsed) : job.initial;
  }
  /** @param {number} dx @param {number} dy */
  jog(dx, dy) {
    if (this.locked || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.prepare({ x: clamp(this.x + dx, 0, maxX), y: clamp(this.y + dy, 0, maxY) }, this.placed);
  }
  // The workshop calls stop() on navigation before saving the tab.
  // Keep the exact in-flight pose until the operator explicitly ends a job.
  stop() { this.running = false; this.testTime = null; }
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
    this.cameraZoom = 2;
    this.downZoom = 1;
    this.insets = new InsetLayout();
    this.feedPreference = undefined;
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

  /** @returns {Save} */
  snapshot() {
    const { x, y } = this.job.initial;
    return { version: 3, pulseRevision: 'B', boardId: this.boardId, x, y, timeScale: this.timeScale, elapsed: this.elapsed,
      locked: this.locked, materials: structuredClone(this.materials) };
  }
  /** @param {Save | (Session & Material & { version: 1 })} saved */
  restore(saved) {
    if (saved == null) return;
    if (saved.version !== 1 && saved.version !== 2 && saved.version !== 3) throw Error('Unknown LumenPnP save version');
    const { timeScale, locked, elapsed } = saved;
    const boardId = saved.version === 1 ? 'practice' : saved.boardId;
    const materials = saved.version === 1 ? {
      practice: { placed: saved.placed, history: saved.history }, pulse: { placed: 0, history: [] },
    } : saved.materials;
    if (!isBoard(boardId) || !inTravel(saved) || typeof locked !== 'boolean' ||
        !Number.isFinite(elapsed) || (!locked && elapsed !== 0) ||
        !(this.spec.capabilities.speeds ?? [1]).includes(timeScale)) throw Error('Invalid LumenPnP save');
    const revision = saved.version === 1 ? undefined : saved.pulseRevision;
    if (revision !== undefined && revision !== 'B') throw Error('Invalid LumenPnP revision');
    for (const id of /** @type {BoardId[]} */ (Object.keys(boards))) {
      const material = materials?.[id];
      const limit = id === 'pulse' && !revision ? 40 : boards[id].placements.length;
      /** @param {number} count */
      const valid = count => Number.isInteger(count) && count >= 0 && count <= limit;
      if (!material || !valid(material.placed) || !Array.isArray(material.history) ||
          !material.history.every(valid)) throw Error('Invalid LumenPnP inventory');
    }
    // Rebuild from the run's starting inventory. Sampling at elapsed time
    // reconstructs held parts and placements without consuming them twice.
    const placed = materials[boardId].placed;
    let time = elapsed;
    if (!revision && boardId === 'pulse' && locked) {
      // Preserve the exact move and its fractional progress. Zero-length feed
      // strokes in the old timeline keep all other move indices in sync.
      const old = plan(saved, placed, boardId, saved.version).moves;
      const i = old.findIndex(m => elapsed < m.end);
      if (i < 0 || elapsed < 0) throw Error('Invalid LumenPnP run time');
      const move = plan(saved, placed, boardId).moves[i];
      // The old park stroke now approaches R13 with both nozzles clear.
      if (move.time !== old[i].time || move.end !== old[i].end)
        time = move.time + (move.end - move.time) * (elapsed - old[i].time) / (old[i].end - old[i].time);
    }
    this.prepare(saved, placed, boardId, time, locked);
    this.materials = structuredClone(materials);
    this.timeScale = timeScale;
  }
}
