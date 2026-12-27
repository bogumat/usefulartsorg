import { boards } from './boards.js';
import { lanes, packageType } from './pulse.js';
import { nozzleAngle, packages, profileFor } from './packages.js';
import { slotFor, slots } from './slots.js';
import { defaultRegistration, transform, validRegistration } from './registration.js';
import { validPickup } from './teaching.js';
import { validateImport } from './import.js';

/** @typedef {ReturnType<typeof emptySetup>['reels']} Reels */
/** @typedef {{ placed: number, history: (number | {placed: number, reels: Reels})[] }} Material */

// Keep the fixed Pulse artwork, reference order, and timer test when moving
// its feeders. Save only the slot keys rather than another copy of the PCB.
export function pulseJob(board) {
  const placements = boards.pulse.placements.map((p, i) => {
    const { value } = lanes.find(l => l.type === p.type);
    const kind = packageType(p.type);
    return { ...p, type: board.placements[i].type, kind, value, footprint: packages[kind].replace(' ', '_') };
  });
  return { name: boards.pulse.label, placements };
}

export function pulseSlots(board) {
  if (board === boards.pulse) return;
  return Object.fromEntries(boards.pulse.placements.map((p, i) => [p.type, board.placements[i].type]));
}

function restorePulse(mapping) {
  if (!mapping) return boards.pulse;
  const job = pulseJob(boards.pulse);
  for (const p of job.placements) p.type = mapping[p.type];
  return importedBoard(validateImport(job), 'pulse');
}

// Only installed slots own tape, reels and pickup points. The chosen
// package supplies the width, pitch and contact height anywhere on the rails.
export function importedBoard(job, id = 'custom') {
  const installed = new Map(), stock = new Map();
  const pockets = job.placements.map(({ type, kind, value, ref }) => {
    if (!installed.has(type)) {
      const profile = profileFor(kind), slot = slotFor(type);
      // Centre a double-width pickup between the two mounting positions.
      const x = profile.width > 12 ? (slot.x + slots[slot.slot].x) / 2 : slot.x;
      const flipped = slot.rear !== !!profile.reversed;
      const code = value || ref;
      installed.set(type, { ...profile, ...slot, x, flipped, kind, value, code, label: code + ' · ' + packages[kind] });
    }
    const { x, y, rear, pitch, flipped, pocketX = .5 } = installed.get(type);
    const offset = stock.get(type) ?? 0;
    stock.set(type, offset + pitch);
    return { x: x + (rear ? -pocketX : pocketX), y, rear, flipped, offset };
  });
  const assigned = [...installed.values()].sort((a, b) => a.slot - b.slot);
  return { ...boards.pulse, id, label: job.name, placements: job.placements, pockets, lanes: assigned,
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

function newReels(available) {
  return Object.fromEntries(available.map(({ type }) => [type, { loaded: type, fault: '', skipped: 0 }]));
}

export function emptySetup(available = lanes) {
  return { registration: defaultRegistration(), reels: newReels(available), pickups: {} };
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
  const reels = newReels(available === revA.lanes ? lanes : available);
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
  const imported = saved.version === 4 && saved.imported ? validateImport(saved.imported, true) : null;
  const fixtures = { ...boards, pulse: restorePulse(saved.pulseSlots), custom: imported && importedBoard(imported) };
  /** @type {Record<string, ReturnType<typeof emptySetup>>} */
  const setups = {};
  /** @type {Record<string, Material>} */
  const materials = {};
  for (const id of Object.keys(fixtures)) {
    const available = id === 'practice' || !fixtures[id] || id === 'pulse' && pulse === revA
      ? pulse.lanes : fixtures[id].lanes;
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
      return { placed: entry.placed, reels: readReels(entry.reels, available) };
    });
    materials[id] = { placed: material.placed, history };
    setups[id] = saved.version === 4 ? readSetup(saved.setups?.[id], available) : emptySetup();
  }
  const mounted = saved.version === 4 ? saved.mounted : 'pulse';
  if (mounted !== 'pulse' && !(mounted === 'custom' && imported) ||
      saved.boardId && saved.boardId !== 'practice' && mounted !== saved.boardId)
    throw Error('Invalid LumenPnP fixture');
  const active = mounted === 'pulse' && pulse === revA ? pulse.lanes : fixtures[mounted].lanes;
  const beforeRecovery = saved.version === 4 && saved.beforeRecovery ? readReels(saved.beforeRecovery, active) : null;
  if (beforeRecovery && (!saved.locked || saved.boardId === 'practice')) throw Error('Invalid LumenPnP recovery');
  return { imported, fixtures, setups, materials, mounted, beforeRecovery };
}
