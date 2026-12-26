import { travelZ } from './layout.js';

export const strokeTime = .22, feedTime = .55;

export function problem(reels, type) {
  const reel = reels[type];
  return reel.loaded === type ? reel.fault : 'wrong';
}

// Stop before a wrong or empty pocket. A missed pickup reaches the part,
// but the vacuum never engages. Test every crossed pick, even at 20×.
export function interruptedPick(board, reels, moves, before, after) {
  if (board.id === 'practice') return null;
  for (const move of moves) {
    if (move.descent === undefined) continue;
    const index = move.to.pickIndex, type = board.placements[index].type;
    const reason = problem(reels, type);
    if (!reason) continue;
    const stop = move.descent + (reason === 'miss' ? strokeTime : 0);
    if (stop >= before && stop <= after)
      return { index, type, reason, stop, arrival: move.descent, progress: null };
  }
  return null;
}

export function restoreFault(saved, board, reels, moves, elapsed, locked) {
  const hit = locked && interruptedPick(board, reels, moves, 0, elapsed);
  if (!hit && !saved) return null;
  if (!hit || !saved || hit.stop !== elapsed || hit.index !== saved.index || hit.reason !== saved.reason ||
      saved.progress !== null && (!Number.isFinite(saved.progress) || saved.progress < 0 || saved.progress >= 1))
    throw Error('Invalid LumenPnP recovery');
  return { ...hit, progress: saved.progress };
}

export function liftAfterMiss(pose, fault) {
  if (fault?.reason !== 'miss' || fault.progress === null) return pose;
  const t = fault.progress;
  return { ...pose, z: pose.z + (travelZ - pose.z) * t * t * (3 - 2 * t) };
}
