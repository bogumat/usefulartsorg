import { boards } from './boards.js';
import { lanes, pickY } from './pulse.js';
import { defaultRegistration, transform, validRegistration } from './registration.js';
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
  const assigned = lanes.map(lane => {
    const part = job.placements.find(p => p.type === lane.type);
    const label = part ? (part.value || part.ref) + ' · ' + lane.label.split(' · ').at(-1) : 'Unused';
    return { ...lane, label };
  });
  return { ...boards.pulse, id: 'custom', label: job.name, placements: job.placements, pockets, lanes: assigned };
}

export function emptySetup() {
  return { registration: defaultRegistration(), reels: Object.fromEntries(lanes.map(({ type }) =>
    [type, { loaded: type, fault: '', skipped: 0 }])) };
}

// Use a rigid transform for placement coordinates. A registration never
// changes the locations of the camera, feeder pockets or gantry limits.
export function correctedBoard(board, { correction }) {
  if (!correction.x && !correction.y && !correction.angle) return board;
  const correct = p => transform(p, board.board, correction);
  return { ...board, fiducials: board.fiducials.map(correct), placements: board.placements.map(correct) };
}

function readReels(saved) {
  const reels = {};
  for (const { type } of lanes) {
    const reel = saved?.[type];
    if (!reel || !lanes.some(l => l.type === reel.loaded) ||
        !['', 'empty', 'miss'].includes(reel.fault) || reel.loaded !== type && reel.fault ||
        !Number.isSafeInteger(reel.skipped) || reel.skipped < 0) {
      throw Error('Invalid LumenPnP feeder');
    }
    reels[type] = { loaded: reel.loaded, fault: reel.fault, skipped: reel.skipped };
  }
  return reels;
}

function readSetup(saved) {
  if (!validRegistration(saved?.registration)) throw Error('Invalid LumenPnP registration');
  return { registration: structuredClone(saved.registration), reels: readReels(saved.reels) };
}

export function restoreBoards(saved) {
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
    const valid = n => Number.isInteger(n) && n >= 0 && n <= (fixtures[id]?.placements.length ?? 0);
    if (!material || !valid(material.placed) || !Array.isArray(material.history) ||
        !fixtures[id] && material.history.length)
      throw Error('Invalid LumenPnP inventory');
    const history = material.history.map(entry => {
      if (valid(entry)) return entry;
      if (saved.version !== 4 || id === 'practice' || !valid(entry?.placed))
        throw Error('Invalid LumenPnP inventory');
      return { placed: entry.placed, reels: readReels(entry.reels) };
    });
    materials[id] = { placed: material.placed, history };
    setups[id] = saved.version === 4 ? readSetup(saved.setups?.[id]) : emptySetup();
  }
  const mounted = saved.version === 4 ? saved.mounted : 'pulse';
  if (mounted !== 'pulse' && !(mounted === 'custom' && imported) ||
      saved.boardId && saved.boardId !== 'practice' && mounted !== saved.boardId)
    throw Error('Invalid LumenPnP fixture');
  const beforeRecovery = saved.version === 4 && saved.beforeRecovery ? readReels(saved.beforeRecovery) : null;
  if (beforeRecovery && (!saved.locked || saved.boardId === 'practice')) throw Error('Invalid LumenPnP recovery');
  return { imported, fixtures, setups, materials, mounted, beforeRecovery };
}
