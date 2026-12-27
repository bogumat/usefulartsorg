import { lanes, packages, packageType } from './pulse.js';
import { slotFor, slots } from './slots.js';

// A job groups components by value and footprint. The slot key (type) tells
// the machine where to pick. The package (kind) determines what it picks.
export const groupKey = ({ footprint, value }) => JSON.stringify([footprint, value]);

export function compatibleLanes(kind) {
  // The package determines which feeder is installed. Both 8 and 12 mm
  // feeders occupy a single slot anywhere on either rail.
  return Object.hasOwn(packages, kind) ? slots : [];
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
  const samePackage = (lane, kind) => packageType(lane.type) === kind;
  for (const prefer of [
    (lane, kind, value) => samePackage(lane, kind) && nominalValue(kind, lane.value) === nominalValue(kind, value),
    samePackage,
    () => true,
  ]) {
    for (const g of groups) {
      const slot = mapping[g.group];
      if (slot.type || !compatibleLanes(slot.kind).length) continue;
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
    if (!slot.type && compatibleLanes(slot.kind).length) slot.type = remaining.next().value ?? '';
  }
  return mapping;
}

export function assignFeeder(groups, mapping, key, change) {
  const group = groups.find(g => g.group === key);
  if (!group) return mapping;
  const current = mapping[key];
  const kind = group.suggested || (change.kind ?? current.kind);
  const candidates = compatibleLanes(kind);
  const fits = type => candidates.some(l => l.type === type);
  const owner = type => groups.find(g => g.group !== key && mapping[g.group].type === type);
  let type = change.type;
  if (type === undefined) {
    // Changing a substitute package must never displace another assignment.
    const free = candidates.filter(l => !owner(l.type));
    const next = free.find(l => packageType(l.type) === kind) ?? free[0];
    type = fits(current.type) ? current.type : next?.type ?? '';
  }
  if (type && !fits(type)) return mapping;
  const updated = { ...mapping, [key]: { type, kind } };
  const other = type && owner(type);
  if (other) {
    // Swap the whole installation, including its tape width and reel.
    // A group without a previous slot leaves the displaced group unmapped.
    const previous = fits(current.type) ? current.type : '';
    updated[other.group] = { ...mapping[other.group], type: previous };
  }
  return updated;
}
