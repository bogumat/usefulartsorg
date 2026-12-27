import { lanes, packageType } from './pulse.js';
import { profileFor } from './packages.js';
import { slotFor, slots } from './slots.js';

// A job groups components by value and footprint. The slot key (type) tells
// the machine where to pick. The package (kind) determines what it picks.
export const groupKey = ({ footprint, value }) => JSON.stringify([footprint, value]);

// Slot numbers increase in the local direction of each blade. The second
// slot of a 16 mm feeder must be free and on that same blade.
const pairStarts = slots.filter(s => slots[s.slot]?.rear === s.rear);
export function compatibleLanes(kind) {
  const profile = profileFor(kind);
  return !profile ? [] : profile.width > 12 ? pairStarts : slots;
}

export function slotTypes(type, kind) {
  const slot = slotFor(type), profile = profileFor(kind);
  if (!slot || !profile) return [];
  if (profile.width <= 12) return [type];
  const next = slots[slot.slot];
  return next?.rear === slot.rear ? [type, next.type] : [];
}

export function feederGroups(rows) {
  const groups = new Map();
  for (const { group, ref, value, footprint, suggested } of rows) {
    if (!groups.has(group)) groups.set(group, { group, ref, refs: [], value, footprint, count: 0, suggested });
    const entry = groups.get(group);
    entry.refs.push(ref);
    entry.count++;
  }
  return [...groups.values()];
}

// Recognise equivalent resistor notations such as 680 kΩ and 680K0
// when preferring a Pulse reel. Keep each source value intact in the job.
function nominalValue(kind, value) {
  const compact = value.replace(/\s/g, '').replace('µ', 'u');
  if (kind !== 'resistor') return compact;
  return Number(compact.replace(/(?:Ω|ohms?|R)$/i, '')
    .replace(/[kK]0*$/, 'e3').replace(/(?:M|[Mm]eg)0*$/, 'e6'));
}

export function autoAssign(groups, previous = {}) {
  // Reassigning the slots keeps a manually chosen package for unknown parts.
  const mapping = Object.fromEntries(groups.map(({ group, suggested }) => [
    group, { kind: suggested || previous[group]?.kind || '', type: '' },
  ]));
  // Keep familiar Pulse assignments first. Fill remaining front slots
  // before installing feeders along the rear rail.
  const free = new Set(slots.map(slot => slot.type));
  // Pack double-width feeders first, leaving one single slot at the
  // end of each full blade. Two odd-length blades hold at most 24 pairs.
  const pairs = pairStarts.filter(s => s.slot % 2 === (s.rear ? 0 : 1)).values();
  for (const item of Object.values(mapping)) {
    if (profileFor(item.kind)?.width !== 16) continue;
    item.type = pairs.next().value?.type ?? '';
    for (const type of slotTypes(item.type, item.kind)) free.delete(type);
  }
  const single = slot => !slot.type && profileFor(slot.kind)?.width <= 12;
  const samePackage = (lane, kind) => packageType(lane.type) === kind;
  for (const prefer of [
    (lane, kind, value) => samePackage(lane, kind) && nominalValue(kind, lane.value) === nominalValue(kind, value),
    samePackage,
    () => true,
  ]) {
    for (const g of groups) {
      const slot = mapping[g.group];
      if (!single(slot)) continue;
      const lane = lanes.find(l => free.has(l.type) && prefer(l, slot.kind, g.value));
      if (lane) {
        slot.type = lane.type;
        free.delete(lane.type);
      }
    }
  }
  // Expand outwards from the stock bank, keeping short jobs compact.
  const distance = type => {
    const { rear, slot } = slotFor(type);
    return rear ? slot : Math.abs(slot - (lanes[0].slot + lanes.at(-1).slot) / 2);
  };
  const remaining = [...free].sort((a, b) => distance(a) - distance(b)).values();
  for (const slot of Object.values(mapping)) {
    if (single(slot)) slot.type = remaining.next().value ?? '';
  }
  return mapping;
}

export function assignFeeder(groups, mapping, key, change) {
  const group = groups.find(g => g.group === key);
  if (!group) return mapping;
  const current = mapping[key];
  const kind = group.suggested || (change.kind ?? current.kind);
  const candidates = compatibleLanes(kind);
  const occupied = new Map();
  for (const g of groups) {
    if (g.group === key) continue;
    const item = mapping[g.group];
    for (const type of slotTypes(item.type, item.kind)) occupied.set(type, g.group);
  }
  let type = change.type;
  if (type === undefined) {
    // Changing package may need more room. Never evict a neighbour.
    const free = candidates.filter(l => slotTypes(l.type, kind).every(t => !occupied.has(t)));
    const next = free.find(l => l.type === current.type) ?? free.find(l => packageType(l.type) === kind) ?? free[0];
    type = next?.type ?? '';
  }
  const target = slotTypes(type, kind);
  if (type && !target.length) return mapping;
  const updated = { ...mapping, [key]: { type, kind } };
  const other = occupied.get(type);
  if (target.some(t => occupied.has(t) && occupied.get(t) !== other)) return mapping;
  if (other) {
    const displaced = mapping[other];
    if (displaced.type !== type) return mapping;
    const back = slotTypes(current.type, displaced.kind);
    if (current.type && !back.length || back.some(t => target.includes(t) ||
        occupied.has(t) && occupied.get(t) !== other)) return mapping;
    updated[other] = { ...displaced, type: current.type };
  }
  return updated;
}
