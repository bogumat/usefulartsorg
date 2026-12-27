import { clamp } from '../../../engine/mechanics/mechanics.js';
import { nozzles, stripZ, travelZ } from './layout.js';
import { feedTime, problem, strokeTime } from './recovery.js';

// Extra leader between the feeder bridge and the pickup window, in mm.
const leader = 18;

export const validPickup = p => !!p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
  Math.hypot(p.x, p.y) <= .15 + 1e-9;

export function teachingSlots(model) {
  const { placements, lanes } = model.bank;
  return lanes.filter(lane => placements.some(p => p.type === lane.type) && !problem(model.reels, lane.type));
}

// Work on a temporary pose with the actual reel and first allocated part.
// Inventory, planned moves, board registration and Undo stay untouched.
export function beginTeaching(model, type) {
  if (model.boardId === 'practice' || model.locked || model.registering || model.placed ||
      model.teaching && (model.teaching.stage !== 'mount' || model.teaching.moving)) return null;
  const lane = teachingSlots(model).find(l => l.type === type);
  if (!lane) return null;
  const { placements, pockets } = model.bank;
  const index = placements.findIndex(p => p.type === type);
  const tip = model.job.moves.find(move => move.action === 'pick' && move.to.pickIndex === index).active;
  model.teaching = {
    lane, type, index, tip, ref: placements[index].ref, pocket: pockets[index],
    stage: 'mount', moving: false, elapsed: 0, mounted: 0, threaded: 0, travel: -lane.pitch - leader,
    start: model.pose, zoom: model.downZoom, offset: { x: 0, y: 0 },
  };
  return model.teaching;
}

export function cancelTeaching(model) {
  if (!model.teaching) return;
  model.pose = model.teaching.start;
  model.downZoom = model.teaching.zoom;
  model.teaching = null;
}

// Start slightly off centre. The measured residual is kept, even on success.
export function aimPickup(model) {
  const t = model.teaching;
  if (!t || t.moving || !['locate', 'teach', 'save'].includes(t.stage)) return;
  t.stage = 'teach';
  model.downZoom = 2;
  model.pose = { ...t.start, x: t.pocket.x, y: t.pocket.y };
  nudgePickup(model, -1.15, .7);
}

export function nudgePickup(model, dx, dy) {
  const t = model.teaching;
  if (t?.stage !== 'teach' || t.moving || ![dx, dy].every(Number.isFinite)) return;
  const x = clamp(model.x + dx - t.pocket.x, -3, 3);
  const y = clamp(model.y + dy - t.pocket.y, -3, 3);
  t.offset = { x, y };
  model.pose = { ...model.pose, x: t.pocket.x + x, y: t.pocket.y + y };
}

// Each action stops at a useful inspection point. The test holds the part
// at travel height until the operator sends it back to the same pocket.
const approach = .6, dwell = .12;
const stroke = 2 * strokeTime + dwell;
const steps = {
  mount: [.75, 'thread'], thread: [1.25, 'advance'], advance: [feedTime, 'locate'],
  teach: [approach + stroke, 'held'], held: [stroke, 'save'],
};

export function startTeachingMove(model) {
  const t = model.teaching;
  if (!t || t.moving || !steps[t.stage] || t.stage === 'teach' && !validPickup(t.offset)) return false;
  t.moving = true;
  t.elapsed = 0;
  return true;
}

function ease(value) {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

function testPose(t) {
  const picking = t.stage === 'teach';
  const tip = nozzles[t.tip];
  const fraction = picking ? ease(t.elapsed / approach) : 1;
  const time = t.elapsed - (picking ? approach : 0);
  const down = ease(Math.min(time, stroke - time) / strokeTime);
  const depth = (travelZ - stripZ - t.lane.height) * down;
  const held = [null, null];
  if (picking === (time >= strokeTime + dwell / 2)) held[t.tip] = t.index;
  return {
    ...t.start, held, pickIndex: t.index,
    x: t.pocket.x + t.offset.x - tip.x * fraction,
    y: t.pocket.y + t.offset.y - tip.y * fraction,
    z: travelZ + (t.tip === 0 ? -depth : depth),
  };
}

export function advanceTeaching(model, dt) {
  const t = model.teaching;
  if (!t?.moving || !(dt > 0)) return;
  const [duration, next] = steps[t.stage];
  t.elapsed = Math.min(duration, t.elapsed + dt);
  const fraction = ease(t.elapsed / duration);
  if (t.stage === 'mount') t.mounted = fraction;
  else if (t.stage === 'thread') {
    // Draw the supply from the reel, then bring the leader into the window.
    t.threaded = fraction;
    t.travel = -t.lane.pitch - leader * (1 - ease((fraction - .6) / .4));
  } else if (t.stage === 'advance') t.travel = -t.lane.pitch * (1 - fraction);
  else model.pose = testPose(t);
  if (t.elapsed === duration) {
    t.stage = next;
    t.moving = false;
  }
}
