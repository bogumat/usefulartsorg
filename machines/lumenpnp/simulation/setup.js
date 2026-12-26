import { boards } from './boards.js';
import { lanes, nozzleAngle, packages, pickY } from './pulse.js';
import { defaultRegistration, transform, validRegistration } from './registration.js';
import { validPickup } from './teaching.js';
import { validateImport } from './import.js';

/** @typedef {ReturnType<typeof emptySetup>['reels']} Reels */
/** @typedef {{ placed: number, history: (number | {placed: number, reels: Reels})[] }} Material */

// The uploaded job and Pulse 12 share the blue board's mounting station.
// Their component allocations, workpiece and setup stay independent.
export function importedBoard(job) {
  const stock = new Map();
  const pockets = job.placements.map(({ type }) => {
    const lane = lanes.find(l => l.type === type);
    const offset = stock.get(type) ?? 0;
    stock.set(type, offset + lane.pitch);
    return { x: lane.x + .5, y: pickY, offset };
  });
  // A slot keeps its identity and position when loaded with a different
  // package. The reel determines the part dimensions and contact height.
  const assigned = lanes.map(lane => {
    const part = job.placements.find(p => p.type === lane.type);
    if (!part) return { ...lane, kind: '', value: '', code: '', label: 'Unused' };
    const { kind, value } = part;
    const profile = lanes.find(l => l.type === kind);
    if (!profile) throw Error('Unknown package for ' + part.ref + '.');
    const code = value || part.ref;
    return { ...profile, type: lane.type, slot: lane.slot, x: lane.x,
      kind, value, code, label: code + ' · ' + packages[kind] };
  });
  return { ...boards.pulse, id: 'custom', label: job.name, placements: job.placements, pockets, lanes: assigned,
    fiducials: job.artwork?.fiducials ?? boards.pulse.fiducials };
}

// A change of substitute can change the nozzle angle. Compare both layouts
// in the original KiCad frame before keeping the measured registration.
export function sameLayout(a, b) {
  const rotation = p => p.angle - nozzleAngle(p.kind, 0);
  return a.name === b.name && a.placements.length === b.placements.length && a.placements.every((p, i) => {
    const q = b.placements[i];
    const turn = (rotation(p) - rotation(q)) / 360;
    return p.ref === q.ref && p.value === q.value && p.footprint === q.footprint &&
      Math.hypot(p.x - q.x, p.y - q.y) < 1e-8 && Math.abs(turn - Math.round(turn)) < 1e-8;
  });
}

function newReels() {
  return Object.fromEntries(lanes.map(({ type }) => [type, { loaded: type, fault: '', skipped: 0 }]));
}

export function emptySetup() {
  return { registration: defaultRegistration(), reels: newReels(), pickups: {} };
}

// Use a rigid transform for placement coordinates. A registration never
// changes the locations of the camera, feeder pockets or gantry limits.
export function correctedBoard(board, { correction }, pickups = {}) {
  if (Object.keys(pickups).length) {
    const pockets = board.pockets.map((pocket, i) => {
      const calibrated = pickups[board.placements[i].type];
      return calibrated ? { ...pocket, x: pocket.x + calibrated.x, y: pocket.y + calibrated.y, calibrated } : pocket;
    });
    board = { ...board, pockets };
  }
  if (!correction.x && !correction.y && !correction.angle) return board;
  const correct = p => transform(p, board.board, correction);
  return { ...board, fiducials: board.fiducials.map(correct), placements: board.placements.map(correct) };
}

// Rev B adds two timing resistor reels after the original six. Start those
// at the pick window for older setups, including Undo and recovery snapshots.
function readReels(saved, available) {
  const reels = newReels();
  for (const { type } of available) {
    const reel = saved?.[type];
    if (!reel || !available.some(l => l.type === reel.loaded) ||
        !['', 'empty', 'miss'].includes(reel.fault) || reel.loaded !== type && reel.fault ||
        !Number.isSafeInteger(reel.skipped) || reel.skipped < 0) {
      throw Error('Invalid LumenPnP feeder');
    }
    reels[type] = { loaded: reel.loaded, fault: reel.fault, skipped: reel.skipped };
  }
  return reels;
}

function readSetup(saved, available) {
  if (!validRegistration(saved?.registration)) throw Error('Invalid LumenPnP registration');
  const pickups = {};
  for (const [type, offset] of Object.entries(saved.pickups ?? {})) {
    if (!available.some(l => l.type === type) || !validPickup(offset)) throw Error('Invalid LumenPnP pickup position');
    pickups[type] = { x: offset.x, y: offset.y };
  }
  return { registration: structuredClone(saved.registration), reels: readReels(saved.reels, available), pickups };
}

// Both earlier boards parked after R12. The illustrative one also had
// different target positions, so its moves need the original durations.
const revA = { ...boards.pulse, placements: boards.pulse.placements.slice(0, 40), lanes: lanes.slice(0, 6) };
export function originalPulse(revision) {
  if (revision === 'A') return revA;
  const { board, placements } = revA;
  const old = {
    C1: [-12, 0], C2: [12, 0], C3: [-7, 9], C4: [-7, -9], C5: [7, 9], C6: [7, -9],
    Q1: [-33, 17], Q2: [-33, -17], Q3: [33, 17], Q4: [33, -17],
    D1: [-33, 6], D2: [-33, -6], D3: [33, 6], D4: [33, -6],
  };
  return { ...revA, placements: placements.map(p => {
    const pos = old[p.ref];
    return pos ? { ...p, x: board.x + pos[0], y: board.y + pos[1] } : p;
  }) };
}

export function restoreBoards(saved) {
  if (![undefined, 'A', 'B'].includes(saved.pulseRevision)) throw Error('Invalid LumenPnP revision');
  const pulse = saved.pulseRevision === 'B' ? boards.pulse : revA;
  const imported = saved.version === 4 && saved.imported ? validateImport(saved.imported) : null;
  const fixtures = { ...boards, custom: imported && importedBoard(imported) };
  /** @type {Record<string, ReturnType<typeof emptySetup>>} */
  const setups = {};
  /** @type {Record<string, Material>} */
  const materials = {};
  for (const id of Object.keys(fixtures)) {
    const savedMaterial = saved.version === 1
      ? id === 'practice' ? saved : { placed: 0, history: [] }
      : saved.materials?.[id];
    const material = id === 'custom' && saved.version < 4 ? { placed: 0, history: [] } : savedMaterial;
    const limit = id === 'pulse' ? pulse.placements.length : fixtures[id]?.placements.length ?? 0;
    const valid = n => Number.isInteger(n) && n >= 0 && n <= limit;
    if (!material || !valid(material.placed) || !Array.isArray(material.history) ||
        !fixtures[id] && material.history.length)
      throw Error('Invalid LumenPnP inventory');
    const history = material.history.map(entry => {
      if (valid(entry)) return entry;
      if (saved.version !== 4 || id === 'practice' || !valid(entry?.placed))
        throw Error('Invalid LumenPnP inventory');
      return { placed: entry.placed, reels: readReels(entry.reels, pulse.lanes) };
    });
    materials[id] = { placed: material.placed, history };
    setups[id] = saved.version === 4 ? readSetup(saved.setups?.[id], pulse.lanes) : emptySetup();
  }
  const mounted = saved.version === 4 ? saved.mounted : 'pulse';
  if (mounted !== 'pulse' && !(mounted === 'custom' && imported) ||
      saved.boardId && saved.boardId !== 'practice' && mounted !== saved.boardId)
    throw Error('Invalid LumenPnP fixture');
  const beforeRecovery = saved.version === 4 && saved.beforeRecovery ? readReels(saved.beforeRecovery, pulse.lanes) : null;
  if (beforeRecovery && (!saved.locked || saved.boardId === 'practice')) throw Error('Invalid LumenPnP recovery');
  return { imported, fixtures, setups, materials, mounted, beforeRecovery };
}
