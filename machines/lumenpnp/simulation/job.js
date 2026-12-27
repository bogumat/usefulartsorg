// @ts-check
import { clamp } from '../../../engine/mechanics/mechanics.js';
import { boards } from './boards.js';
import { alignmentFor, centred, pocketVariation } from './alignment.js';
import { emptySetup, correctedBoard, importedBoard, originalPulse, pulseJob, pulseSlots, restoreBoards, sameLayout } from './setup.js';
import { slotName } from './slots.js';
import { profileFor } from './packages.js';
import { validateImport } from './import.js';
import { defaultRegistration, validMount, validRegistration } from './registration.js';
import { feedTime, interruptedPick, liftAfterMiss, restoreFault, strokeTime } from './recovery.js';
import { advanceInspection, beginInspection, endInspection } from './inspection.js';
import { advanceTeaching, beginTeaching, cancelTeaching, validPickup } from './teaching.js';
import { InsetLayout } from './insets.js';
import {
  boardZ, camera, maxX, maxY, nozzles, park, start, stripZ, travelZ,
} from './layout.js';

/** @typedef {keyof typeof boards | 'custom'} BoardId */
/** @typedef {import('./setup.js').Reels} Reels */
/** @typedef {import('./setup.js').Material} Material */
/** @typedef {{ x: number, y: number }} Point */
/** @typedef {Point & { elapsed: number, locked: boolean, timeScale: number }} Session */
/** @typedef {Session & { version: 2 | 3 | 4, boardId: BoardId, materials: Record<BoardId, Material>, mounted?: string, pulseRevision?: 'A' | 'B',
 * pulseSlots?: object, variation?: boolean, setups?: object, imported?: object | null, fault?: object | null, beforeRecovery?: Reels | null }} Save */
/** @typedef {Point & { z: number, angles: number[], held: (number | null)[],
 *                     placed: number, indexed: number, pickIndex: number }} Pose */
/** @typedef {NonNullable<ReturnType<typeof alignmentFor>> & { phase: string, arrival: number }} Alignment */
/** @typedef {{ from: Pose, to: Pose, time: number, end: number, action: string, stage: string,
 *              active: number | null, last: boolean, descent?: number, alignment?: Alignment }} Move */

/** @param {unknown} id @returns {id is BoardId} */
const isBoard = id => typeof id === 'string' && (Object.hasOwn(boards, id) || id === 'custom');

/** @param {Point} point */
const inTravel = ({ x, y }) => Number.isFinite(x) && x >= 0 && x <= maxX &&
  Number.isFinite(y) && y >= 0 && y <= maxY;

// Nominal TLC555 half-periods are ln(2) × RC. Both timing caps are 1 µF.
const halfPeriod = new Map();
for (const n of [11, 12, 1, 5, 6, 7]) halfPeriod.set('LED' + n, Math.LN2 * .68);
for (const n of [2, 3, 4, 8, 9, 10]) halfPeriod.set('LED' + n, Math.LN2);

// V2 jobs picked from six stationary strips on the deck.
/** @param {number} index */
function oldPocket(index) {
  const i = boards.pulse.lanes.findIndex(lane => lane.type === boards.pulse.placements[index].type);
  return { x: [340, 352, 364, 376, 388, 403][i], y: 252 - boards.pulse.pockets[index].offset };
}

// OpenPnP coordinates track the down-looking camera. Both nozzles use the
// same Z belt, so for every mm N1 travels down, N2 travels up one mm.
/** @param {Point} origin @param {number} placed @param {typeof boards.practice | typeof boards.pulse} board */
function plan({ x, y }, placed, board, oldStrips = false, variation = false) {
  const { id: boardId, fiducials, placements, pockets, lanes } = board;
  const offsets = placements.map((p, i) => {
    const lane = lanes.find(l => l.type === p.type);
    return variation && lane ? pocketVariation(i, lane) : centred;
  });
  // Account for both the direction of the rail and the orientation
  // of the part in its carrier before rotating over the camera.
  const turns = placements.map((p, i) => pockets[i].flipped ? ((p.angle + 720) % 360) - 180 : p.angle);
  const readings = placements.map((_, i) => alignmentFor(offsets[i], turns[i], pockets[i].calibrated));
  /** @type {Pose} */
  const initial = { x, y, z: travelZ, angles: [0, 0], held: [null, null], placed, indexed: placed, pickIndex: placed };
  /** @type {Move[]} */
  const moves = [];
  let pose = initial, time = 0;

  /** @param {string} action @param {string} stage @param {Point} target
   *  @param {number | null} active */
  function visit(action, stage, target, active = null, index = 0) {
    const reading = readings[index];
    /** @param {number} seconds @param {Partial<Pose>} changes */
    function move(seconds, changes, phase = '') {
      const to = { ...pose, ...changes };
      const alignment = phase && reading ? { ...reading, phase, arrival } : undefined;
      moves.push({ from: pose, to, time, end: time + seconds, action, stage, active, last: false, alignment });
      time += seconds;
      pose = to;
    }
    const offset = active === null ? { x: 0, y: 0 } : nozzles[active];
    const shift = action === 'place' && reading ? reading.correction : centred;
    const x = target.x - offset.x + shift.x, y = target.y - offset.y + shift.y;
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
      corrected[active] = turns[index] + (reading?.correction.angle ?? 0);
      if (reading) {
        // Acquire the unturned part, rotate it, then centre it for a final view.
        move(.38, {}, 'Measure');
        move(.5, { angles: corrected }, 'Rotate');
        move(.32, { x: x + reading.correction.x, y: y + reading.correction.y }, 'Centre');
        move(.24, {}, 'Aligned');
      } else move(.36, { angles: corrected });
    } else {
      const picking = action === 'pick';
      const lane = lanes.find(lane => lane.type === placements[index].type);
      if (!lane || !(lane.height > 0 && stripZ + lane.height < travelZ)) {
        throw Error('Invalid feeder height for ' + placements[index].ref);
      }
      const contact = (picking ? stripZ : boardZ) + lane.height;
      const held = pose.held.slice();
      held[active] = picking ? index : null;
      move(strokeTime, { z: active === 0 ? contact : 2 * travelZ - contact });
      // Change ownership only at the bottom of the stroke.
      move(.1, { held, placed: pose.placed + (picking ? 0 : 1) });
      move(strokeTime, { z: travelZ });
      // Keep indexing inside the pick step, after the tip clears the tape.
      if (picking && boardId !== 'practice') move(oldStrips ? 0 : feedTime, { indexed: index + 1 });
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
      // Uploaded rows can arrive in any order. Reserve larger packages for N1.
      if (boardId === 'custom' && profileFor(batch[1]?.part.kind)?.large) {
        if (profileFor(batch[0].part.kind)?.large) batch.pop();
        else { batch[0].n = 1; batch[1].n = 0; }
      }
      batch.forEach(({ part, index, n }) => visit('pick', `N${n + 1} · Pick ${part.ref}`,
        oldStrips ? oldPocket(index) : pockets[index], n, index));
      batch.forEach(({ part, index, n }) => visit('align', `N${n + 1} · Align ${part.ref}`, camera, n, index));
      batch.forEach(({ part, index, n }) => visit('place', `N${n + 1} · Place ${part.ref}`, part, n, index));
      first += batch.length;
    }
    visit('park', 'Park the head', park);
  }
  return { initial, moves, duration: time, offsets };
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
    this.jogSize = 10;
    this.timeScale = 1;
    this.variation = false;
    this.cameraZoom = 2;
    this.downZoom = 1;
    this.insets = new InsetLayout();
    this.showFeeds = false;
    this.running = this.locked = false;
    /** @type {number | null} */
    this.testTime = null;
    /** @type {ReturnType<typeof beginTeaching> | null} */
    this.teaching = null;
    /** @type {ReturnType<typeof beginInspection> | null} */
    this.inspection = null;
    this.elapsed = this.until = 0;
    this.inspectFrom = Infinity;
    /** @type {BoardId} */
    this.boardId = 'practice';
    /** @type {Record<BoardId, Material>} */
    this.materials = { practice: { placed: 0, history: [] }, pulse: { placed: 0, history: [] }, custom: { placed: 0, history: [] } };
    this.setups = { practice: emptySetup(), pulse: emptySetup(), custom: emptySetup() };
    /** @type {'pulse' | 'custom'} */
    this.mounted = 'pulse';
    /** @type {ReturnType<typeof validateImport> | null} */
    this.imported = null;
    this.fixtures = { ...boards, custom: boards.pulse };
    /** @type {Point & {registration: ReturnType<typeof defaultRegistration>, zoom: number} | null} */
    this.draft = null;
    /** @type {{index: number, reason: string, type: string, arrival: number, stop: number, progress: number | null} | null} */
    this.fault = null;
    /** @type {Reels | null} */
    this.beforeRecovery = null;
    this.board = correctedBoard(this.nominal, this.registration);
    this.job = plan(start, 0, this.board);
    this.pose = this.job.initial;
  }

  /** @param {boolean} enabled */
  setVariation(enabled) {
    if (this.locked || this.manual || this.complete) return;
    this.variation = enabled;
    this.prepare(this.pose, this.placed);
  }
  /** @param {number} index @param {BoardId} id */
  pickupError(index, id = this.boardId) {
    return id === this.boardId && !this.teaching ? this.job.offsets[index] : centred;
  }
  get nominal() { return this.fixtures[this.boardId]; }
  get bank() { return this.fixtures[this.mounted]; }
  get reels() { return this.setups[this.mounted].reels; }
  get registration() { return this.setups[this.boardId].registration; }
  get registering() { return !!this.draft; }
  get manual() { return this.registering || !!this.teaching || !!this.inspection; }
  /** @param {string} type @param {Point} offset */
  finishTeaching(type, offset) {
    if (this.teaching?.stage !== 'save' || this.teaching.type !== type || !validPickup(offset)) return false;
    cancelTeaching(this);
    Object.assign(this.setups[this.boardId].pickups, { [type]: { x: offset.x, y: offset.y } });
    this.prepare(this.pose, this.placed);
    return true;
  }
  get history() { return this.materials[this.boardId].history; }
  // Both boards stay mounted. Only the selected job can have parts in flight.
  /** @param {string} id */
  countFor(id) {
    if (!isBoard(id)) return 0;
    return id === this.boardId ? this.placed : this.materials[id].placed;
  }
  /** @param {string} id */
  selectBoard(id) {
    if (this.locked || this.manual || !isBoard(id) || id === 'custom' && !this.imported) return false;
    if (id !== this.boardId) this.prepare(this.pose, this.materials[id].placed, id);
    return true;
  }
  get feederJob() {
    return this.boardId === 'pulse' ? pulseJob(this.nominal) : this.imported;
  }
  get canRemap() {
    return this.boardId !== 'practice' && !this.locked && !this.manual && !this.complete;
  }
  /** @param {ReturnType<typeof validateImport>} job */
  remapImport(job) {
    if (!this.canRemap) throw Error('Finish setup or stop the job before changing feeders.');
    const current = this.feederJob, next = validateImport(job);
    if (!current || !sameLayout(current, next)) throw Error('The board layout has changed.');
    for (let i = 0; i < this.placed; i++) {
      if (next.placements[i].kind !== current.placements[i].kind)
        throw Error('Keep the package for parts already placed.');
    }
    const id = this.mounted;
    const board = importedBoard(next, id);
    const setup = { ...emptySetup(board.lanes), registration: this.registration };
    plan(this.pose, this.placed, correctedBoard(board, setup.registration));
    // Undo still restores the previous placement count. Reel faults and
    // taught pickups belong to the old installation, even in older entries.
    const history = this.history.map(h => typeof h === 'number' ? h : h.placed);
    this.materials[id] = { placed: this.placed, history };
    this.setups[id] = setup;
    if (id === 'custom') this.imported = next;
    this.fixtures[id] = board;
    this.prepare(this.pose, this.placed);
  }
  /** @param {ReturnType<typeof validateImport>} job */
  loadImport(job) {
    if (this.locked || this.manual) throw Error('Finish setup or stop the job first.');
    const imported = validateImport(job);
    const board = importedBoard(imported);
    plan(this.pose, 0, board);
    this.imported = imported;
    this.fixtures.custom = board;
    this.materials.custom = { placed: 0, history: [] };
    this.setups.custom = emptySetup(board.lanes);
    this.prepare(this.pose, 0, 'custom');
  }

  /** @param {ReturnType<typeof defaultRegistration>['mount']} mount */
  beginRegistration(mount) {
    if (this.locked || this.placed || this.manual || !validMount(mount)) return false;
    this.draft = { x: this.x, y: this.y, registration: this.registration, zoom: this.downZoom };
    this.downZoom = 2;
    this.setups[this.boardId].registration = { ...defaultRegistration(), mount: { ...mount } };
    this.prepare(this.pose, 0);
    return true;
  }
  cancelRegistration() {
    if (!this.draft) return;
    const { x, y, registration, zoom } = this.draft;
    this.downZoom = zoom;
    this.draft = null;
    this.setups[this.boardId].registration = registration;
    this.prepare({ x, y }, 0);
  }
  /** @param {ReturnType<typeof defaultRegistration>} registration */
  setRegistration(registration) {
    if (this.teaching || this.locked || this.placed || !validRegistration(registration)) return false;
    if (this.draft) this.downZoom = this.draft.zoom;
    this.draft = null;
    this.setups[this.boardId].registration = structuredClone(registration);
    // Undoing a board exchange cannot move parts onto a new fixture.
    this.history.length = 0;
    this.prepare(this.pose, 0);
    return true;
  }
  get busy() {
    const scan = this.inspection;
    return this.running || this.testing || !!this.teaching?.moving || !!(scan?.travel || scan?.scanning || scan?.repair);
  }
  get testing() { return this.testTime !== null; }
  toggleTest() {
    if (!this.manual && this.boardId === 'pulse' && this.complete) this.testTime = this.testing ? null : 0;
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
    if (this.teaching) return this.teaching.index;
    const index = this.boardId === 'practice' ? this.materials[this.mounted].placed : this.pose.pickIndex;
    return Math.min(index, this.bank.placements.length - 1);
  }
  get feeding() {
    if (this.fault?.reason === 'empty' && this.fault.progress !== null) return this.fault.type;
    const { indexed } = this.pose;
    return Number.isInteger(indexed) ? null : this.bank.placements[Math.floor(indexed)].type;
  }
  /** @param {string} type */
  feedDistance(type) {
    const indexed = this.boardId === 'practice' ? this.materials[this.mounted].placed : this.pose.indexed;
    const lane = this.bank.lanes.find(l => l.type === type);
    if (!lane) return 0;
    const cleared = this.fault?.type === type && this.fault.reason === 'empty' ? this.fault.progress ?? 0 : 0;
    return lane.pitch * (this.reels[type].skipped + cleared + this.bank.placements.reduce(
      (n, p, i) => n + (p.type === type ? clamp(indexed - i, 0, 1) : 0), 0));
  }
  /** @param {string} type @param {string} loaded @param {string} fault */
  setupReel(type, loaded, fault) {
    const valid = (/** @type {string} */ key) => this.bank.placements.some(p => p.type === key);
    if (this.locked || this.manual || !valid(type) || !valid(loaded) ||
        !['', 'miss', 'empty'].includes(fault)) return false;
    this.reels[type] = { ...this.reels[type], loaded, fault: loaded === type ? fault : '' };
    return true;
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
  samplePose() {
    const move = this.current;
    return move ? sample(move, this.elapsed) : this.job.initial;
  }
  get action() { return this.current?.action ?? null; }
  get active() { return this.current?.active ?? null; }
  get stage() {
    if (this.testing) return 'LED test · 1×';
    if (this.registering) return 'Registering board';
    if (this.teaching) return 'Teaching ' + slotName(this.teaching.lane).toLowerCase() + ' · 1×';
    if (this.inspection) return this.inspection.repair ? 'Reworking part · 1×' : 'Board inspection · 1×';
    if (this.fault) return this.fault.progress === null ? 'Check feeder' : 'Recovering pick';
    const next = this.board.placements[this.placed];
    return this.current?.stage ?? (next ? `Ready for ${next.ref}` : 'Board complete');
  }

  toggle() {
    if (this.complete || this.manual || this.fault?.progress === null) return;
    this.locked = true;
    this.running = !this.running;
    this.until = this.job.duration;
    this.inspectFrom = Infinity;
  }
  /** @param {string} [action] */
  nextMove(action) {
    if (this.running || this.fault || this.manual) return;
    return this.job.moves.find(move => move.last && move.end > this.elapsed &&
      (!action || move.action === action));
  }
  /** @param {string} [action] */
  runTo(action) {
    const next = this.nextMove(action);
    if (!next) return false;
    this.until = next.end;
    this.inspectFrom = action === 'pick' ? next.descent ?? Infinity
      : action === 'align' ? next.alignment?.arrival ?? Infinity : Infinity;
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
  recover() {
    const hit = this.fault;
    if (!hit || this.running || hit.progress !== null) return;
    hit.progress = 0;
    this.running = true;
  }
  /** @param {number} dt */
  advance(dt) {
    if (!(dt > 0)) return;
    if (this.teaching) return advanceTeaching(this, dt);
    if (this.inspection) return advanceInspection(this, dt);
    if (this.testTime !== null) {
      this.testTime += dt; // Test the finished circuit at 1× regardless of placement time-lapse.
      return;
    }
    if (!this.running) return;
    // Keep both tips and any first pickup intact while correcting the second.
    const hit = this.fault;
    if (hit) {
      if (hit.progress === null) return;
      hit.progress = Math.min(1, hit.progress + dt / (hit.reason === 'empty' ? feedTime : strokeTime));
      if (hit.progress < 1) {
        this.pose = liftAfterMiss(this.samplePose(), hit);
        return;
      }
      this.beforeRecovery ??= structuredClone(this.reels);
      const reel = this.reels[hit.type];
      if (hit.reason === 'empty') reel.skipped++;
      reel.loaded = hit.type;
      reel.fault = '';
      this.elapsed = hit.arrival;
      this.pose = this.samplePose();
      this.running = false;
      this.fault = null;
      this.nextPick();
      return;
    }
    // Next pick and Next alignment show the contact or correction at 1×.
    // Split a frame crossing that boundary in real seconds.
    let delta = dt * this.timeScale;
    if (this.inspectFrom < this.until && this.timeScale > 1) {
      const fast = Math.min(dt, Math.max(0, this.inspectFrom - this.elapsed) / this.timeScale);
      delta = fast * this.timeScale + (dt - fast);
    }
    const next = Math.min(this.until, this.elapsed + delta);
    this.fault = interruptedPick(this.board, this.reels, this.job.moves, this.elapsed, next);
    this.elapsed = this.fault?.stop ?? next;
    if (this.fault) this.running = false;
    const move = this.current;
    if (move) this.pose = sample(move, this.elapsed);
    if (this.elapsed === this.job.duration) this.endJob();
    else if (this.elapsed === this.until) this.running = false;
  }

  /** @param {Point} origin @param {number} placed @param {BoardId} boardId */
  prepare(origin, placed, boardId = this.boardId, elapsed = 0, locked = false) {
    const board = correctedBoard(this.fixtures[boardId], this.setups[boardId].registration, this.setups[boardId].pickups);
    const job = plan(origin, placed, board, false, this.variation);
    if (locked && !(elapsed >= 0 && elapsed < job.duration)) throw Error('Invalid LumenPnP run time');
    this.fault = null;
    this.testTime = null;
    this.boardId = boardId;
    this.board = board;
    if (boardId !== 'practice') this.mounted = boardId;
    this.materials[boardId].placed = placed;
    this.job = job;
    this.elapsed = elapsed;
    this.until = 0;
    this.running = false;
    this.locked = locked;
    this.pose = this.samplePose();
  }
  /** @param {number} dx @param {number} dy */
  jog(dx, dy) {
    if (this.locked || this.inspection || this.teaching || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.prepare({ x: clamp(this.x + dx, 0, maxX), y: clamp(this.y + dy, 0, maxY) }, this.placed);
  }
  // The workshop calls stop() on navigation before saving the tab.
  // Keep the exact in-flight pose until the operator explicitly ends a job.
  stop() {
    this.running = false;
    this.testTime = null;
    cancelTeaching(this);
    endInspection(this);
  }
  endJob() {
    if (!this.locked) return;
    // The populated prefix determines normal tape travel. A recovered
    // gap or changed reel must also rewind when the operator undoes a run.
    const { placed } = this.job.initial;
    if (this.beforeRecovery) this.history.push({ placed, reels: this.beforeRecovery });
    else if (this.placed !== placed) this.history.push(placed);
    this.beforeRecovery = null;
    this.prepare(this.pose, this.placed);
  }
  reset() {
    this.stop();
    this.cancelRegistration();
    this.endJob();
    this.jogSize = 10;
    this.timeScale = 1;
    this.variation = false;
    this.cameraZoom = 2;
    this.downZoom = 1;
    this.insets = new InsetLayout();
    this.showFeeds = false;
    this.prepare(start, this.placed);
  }
  resetMaterial() {
    if (this.locked || this.manual || !this.placed) return;
    if (this.boardId === 'practice') this.history.push(this.placed);
    else {
      this.history.push({ placed: this.placed, reels: this.reels });
      this.setups[this.boardId].reels = emptySetup(this.nominal.lanes).reels;
    }
    this.prepare(this.pose, 0);
  }
  get undoReason() {
    if (this.registering) return 'Finish registration first';
    if (this.manual) return 'Finish the exercise first';
    if (this.locked) return 'Stop the job first';
    return this.history.length ? '' : 'No material change to undo';
  }
  get canUndo() { return !this.undoReason; }
  undo() {
    if (!this.canUndo) return false;
    const prior = this.history.pop() ?? 0;
    if (typeof prior === 'object') this.setups[this.boardId].reels = prior.reels;
    this.prepare(this.pose, typeof prior === 'object' ? prior.placed : prior);
    return true;
  }

  /** @returns {Save} */
  snapshot() {
    const { x, y } = this.draft ?? this.job.initial;
    const setups = structuredClone(this.setups);
    if (this.draft) setups[this.boardId].registration = structuredClone(this.draft.registration);
    return { version: 4, pulseRevision: 'B', variation: this.variation, boardId: this.boardId, x, y, timeScale: this.timeScale, elapsed: this.elapsed,
      locked: this.locked, materials: structuredClone(this.materials), setups, mounted: this.mounted,
      pulseSlots: pulseSlots(this.fixtures.pulse), imported: structuredClone(this.imported), fault: structuredClone(this.fault),
      beforeRecovery: structuredClone(this.beforeRecovery) };
  }
  /** @param {Save | (Session & Material & { version: 1 })} saved */
  restore(saved) {
    if (saved == null) return;
    if (![1, 2, 3, 4].includes(saved.version)) throw Error('Unknown LumenPnP save version');
    const { timeScale, locked, elapsed } = saved;
    const boardId = saved.version === 1 ? 'practice' : saved.boardId;
    if (!isBoard(boardId) || !inTravel(saved) || typeof locked !== 'boolean' ||
        !Number.isFinite(elapsed) || (!locked && elapsed !== 0) ||
        !(this.spec.capabilities.speeds ?? [1]).includes(timeScale)) throw Error('Invalid LumenPnP save');
    const state = restoreBoards(saved);
    if (boardId === 'custom' && !state.imported) throw Error('Invalid LumenPnP board');
    const { materials, fixtures, setups } = state;
    const board = correctedBoard(fixtures[boardId], setups[boardId].registration, setups[boardId].pickups);
    // Rebuild from the run's starting inventory. Sampling at elapsed time
    // reconstructs held parts and placements without consuming them twice.
    const placed = materials[boardId].placed;
    let time = elapsed;
    const variation = saved.version === 4 && saved.variation !== undefined ? saved.variation : false;
    if (typeof variation !== 'boolean') throw Error('Invalid LumenPnP pickup variation');
    const job = plan(saved, placed, board, false, variation);
    if (saved.version !== 1 && saved.pulseRevision !== 'B' && boardId === 'pulse' && locked) {
      // Preserve the exact move and its fractional progress. Zero-length feed
      // strokes in the old timeline keep all other move indices in sync.
      const prior = correctedBoard(originalPulse(saved.pulseRevision), setups.pulse.registration);
      const old = plan(saved, placed, prior, saved.version === 2).moves;
      const i = old.findIndex(m => elapsed < m.end);
      if (i < 0 || elapsed < 0) throw Error('Invalid LumenPnP run time');
      const move = job.moves[i];
      // The old park stroke becomes the approach to R13 with both tips clear.
      if (move.time !== old[i].time || move.end !== old[i].end)
        time = move.time + (move.end - move.time) * (elapsed - old[i].time) / (old[i].end - old[i].time);
    }
    if (locked && !(time >= 0 && time < job.duration)) throw Error('Invalid LumenPnP run time');
    const hit = restoreFault(saved.version === 4 && saved.fault, board, setups[boardId].reels, job.moves, time, locked);
    this.stop();
    Object.assign(this, state);
    this.variation = variation;
    this.draft = null;
    this.prepare(saved, placed, boardId, time, locked);
    this.fault = hit;
    this.pose = liftAfterMiss(this.pose, hit);
    this.timeScale = timeScale;
  }
}
