import { height, stripZ, worldX, worldZ } from './layout.js';
import { pickY, reelCentre } from './pulse.js';

// Rail choice is local to a view of the installed bank. Keep it steady
// during a run even as the pick window follows parts between the rails.
const selected = new WeakMap();
export const hasRail = (bank, rear) => bank.lanes.some(lane => !!lane.rear === rear);

export function rearView(model) {
  if (model.teaching) return !!model.teaching.lane.rear;
  const choice = selected.get(model);
  return choice?.bank === model.bank ? choice.rear : !!model.bank.pockets[0].rear;
}

export const railView = (name, rear) => (rear ? 'Rear ' : 'Front ') + name.toLowerCase();

// The two sides share one toolbar button and one set of view controls.
export function prepareRail(model, rig, request) {
  const match = /^(Front|Rear) (feeders|reels)$/.exec(request);
  if (!match) return;
  const rear = match[1] === 'Rear';
  if (hasRail(model.bank, rear)) selected.set(model, { bank: model.bank, rear });
  return { name: match[2] === 'feeders' ? 'Feeders' : 'Reels', enclosed: false };
}

/** @returns {import('../../../engine/simulation/contracts.js').CameraView<import('./job.js').LumenPnP>} */
export function feederView(model, reels = false) {
  const rear = rearView(model), sign = rear ? -1 : 1;
  const lanes = model.bank.lanes.filter(lane => !!lane.rear === rear);
  const xs = lanes.map(lane => worldX(lane.x));
  const left = Math.min(...xs), right = Math.max(...xs);
  const x = (left + right) / 2, span = right - left;
  const z = worldZ(lanes[0].y ?? pickY);
  if (!reels) return {
    angles: rear ? [180, 35] : [6, 46],
    target: [x, height(stripZ) + 4, z + sign * 27],
    frame: [span + 34, 90 + span * .08],
  };

  // At the oblique angle a wider rack adds to both projected dimensions.
  // Leave room for the reel descending onto its spindle during teaching.
  const lift = model.teaching ? 160 : 0;
  const distance = reelCentre.z - worldZ(pickY) - 77;
  return {
    angles: [rear ? -121 : 59, 29],
    target: [x, reelCentre.y - 30 + lift / 2, z + sign * distance],
    frame: [404 + span * .55, 240 + span * .42 + lift],
  };
}
