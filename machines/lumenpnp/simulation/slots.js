import { origin } from './layout.js';
import { lanes, pickY } from './pulse.js';

// Looking from the front, the rear blade and its pickup windows run right
// to left. Both nozzle offsets must stay inside the 487 mm Y travel.
const perRail = 25, spacing = 15.6, rearPickY = 420;
export const slots = Array.from({ length: 2 * perRail }, (_, i) => {
  const slot = i + 1, rear = i >= perRail;
  const offset = (i % perRail - (perRail - 1) / 2) * spacing;
  // Preserve the original front slot keys for saved jobs and Pulse 12.
  const type = lanes.find(lane => lane.slot === slot)?.type ?? 'slot' + slot;
  return { type, slot, rear, x: origin.x + (rear ? -offset : offset), y: rear ? rearPickY : pickY };
});

const byType = new Map(slots.map(slot => [slot.type, slot]));
export const slotFor = type => byType.get(type);

export const slotNumbers = ({ slot, width }) => width === 16 ? slot + '–' + (slot + 1) : String(slot);
export const slotName = lane => (lane.width === 16 ? 'Slots ' : 'Slot ') + slotNumbers(lane);
