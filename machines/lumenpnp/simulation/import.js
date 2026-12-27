import { packageType, pulseBoard, pulseFiducials } from './pulse.js';
import { nozzleAngle, packages, profileFor } from './packages.js';
import { artworkContains, validateArtwork } from './artwork.js';
import { autoAssign, feederGroups, groupKey, slotTypes } from './assignments.js';
import { slotFor, slots } from './slots.js';

export { assignFeeder, autoAssign, compatibleLanes, feederGroups, groupKey } from './assignments.js';

export const maxFileSize = 64 * 1024;
const columns = ['Ref', 'Val', 'Package', 'PosX', 'PosY', 'Rot', 'Side'];

// KiCad exports quoted fields, including commas and doubled quotes in values.
function csv(text) {
  const rows = [];
  let row = [], field = '', quoted = false, closed = false;
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n';
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (source[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === ',' || c === '\n') {
      row.push(field.trim());
      field = '';
      closed = false;
      if (c === '\n') {
        if (row.length > 1 || row[0]) rows.push(row);
        row = [];
      }
    } else if (c === '"' && !closed && !field.trim()) {
      quoted = true;
      field = '';
    } else if (c === '"' || (closed && !/\s/.test(c))) {
      throw Error('Check CSV quoting in row ' + (rows.length + 1) + '.');
    } else field += c;
  }
  if (quoted) throw Error('Missing closing quote in the CSV.');
  return rows;
}

function suggest({ footprint, ref }) {
  const name = footprint.split(':').pop().toUpperCase();
  // KiCad permits a generic R or L land pattern for a ferrite bead.
  // Only classify it as a bead when the reference or footprint says so.
  if (/^FB/i.test(ref) || /^FERRITEBEAD_/.test(name)) {
    if (/^(?:FERRITEBEAD_|[LR]_)?0603(?:$|_)/.test(name)) return 'bead0603';
    if (/^(?:FERRITEBEAD_|[LR]_)?0805(?:$|_)/.test(name)) return 'bead0805';
  }
  if (/^C_0603(?:$|_)/.test(name)) return 'c0603';
  if (/^C_1206(?:$|_)/.test(name)) return 'c1206';
  if (/^R_1206(?:$|_)/.test(name)) return 'r1206';
  if (/^CP_ELEC_(?:PANASONIC_FK_)?D6\.3_H5\.8(?:$|_)/.test(name)) return 'panasonicFK';
  if (/^VSSOP[-_]?10(?:$|_3X3MM_P0\.5MM(?:$|_))/.test(name)) return 'vssop10';
  if (/^WQFN[-_]?16-1EP_3X3MM_P0\.5MM_EP1\.6X1\.6MM(?:$|_)/.test(name)) return 'wqfn16';
  if (/^(?:D_)?SOD[-_]?323(?:$|_)/.test(name)) return 'sod323';
  if (/^(?:D_)?SOD[-_]?123F(?:$|_)/.test(name)) return 'sod123f';
  if (/^SOIC[-_]?8(?!\d)/.test(name)) return 'ic';
  if (/^SOT[-_]?23(?:$|_|-3(?:$|_))/.test(name)) return 'transistor';
  if (/^(?:D_)?SOD[-_]?123(?:$|_)/.test(name)) return 'diode';
  if (/^R_0603(?:$|_)/.test(name) || (/^0603(?:$|_)/.test(name) && /^R/i.test(ref))) return 'resistor';
  if (/^LED_0805(?:$|_)/.test(name)) return 'led';
  if (/^C_0805(?:$|_)/.test(name)) return 'capacitor';
  if (/^0805(?:$|_)/.test(name)) {
    if (/^C/i.test(ref)) return 'capacitor';
    if (/^(LED|D)/i.test(ref)) return 'led';
  }
  return '';
}

function validText(s) {
  return typeof s === 'string' && s.length <= 160 && !/[\x00-\x1f\x7f]/.test(s);
}

function checkPart(p, refs) {
  if (!p || !validText(p.ref) || !p.ref.trim() || !validText(p.value) ||
      !validText(p.footprint) || !p.footprint.trim()) throw Error('Check the reference, value and package fields.');
  const key = p.ref.toUpperCase();
  if (refs.has(key)) throw Error('Duplicate reference ' + p.ref + '.');
  refs.add(key);
  if (![p.x, p.y, p.angle].every(Number.isFinite) || Math.abs(p.angle) > 360) {
    throw Error('Invalid position or rotation for ' + p.ref + '.');
  }
}

function requireParts(parts) {
  if (!Array.isArray(parts) || !parts.length) throw Error('Include at least one top-side placement.');
}

export function parsePlacements(text) {
  if (typeof text !== 'string' || text.length > maxFileSize) throw Error('Choose a CSV up to 64 KiB.');
  const [header = [], ...records] = csv(text);
  const names = header.map(s => s.toLowerCase());
  const indices = columns.map(name => names.indexOf(name.toLowerCase()));
  if (indices.includes(-1) || new Set(names).size !== names.length) {
    throw Error('Expected KiCad columns ' + columns.join(', ') + '.');
  }
  requireParts(records);
  const refs = new Set();
  return records.map((fields, i) => {
    if (fields.length !== header.length) throw Error('Check the column count in row ' + (i + 2) + '.');
    const [ref, value, footprint, x, y, rot, side] = indices.map(index => fields[index]);
    if (!/^(top|front|F\.Cu)$/i.test(side)) throw Error('Export the top side only. Check ' + ref + '.');
    const number = s => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN;
    const part = { ref, value, footprint, x: number(x), y: number(y), angle: number(rot) % 360 };
    checkPart(part, refs);
    return { ...part, group: groupKey(part), suggested: suggest(part) };
  });
}

// Reopen an import in the KiCad frame before changing a substitute package.
// The stored angle is the nozzle angle, which already accounts for the tape.
export function importRows(job) {
  return job.placements.map(p => ({
    ...p, group: groupKey(p), suggested: p.substitute ? '' : suggest(p),
    x: p.x - (job.artwork?.offsetX ?? 0), y: p.y - (job.artwork?.offsetY ?? 0),
    angle: (p.angle - nozzleAngle(p.kind, 0)) % 360,
  }));
}

// A placement file has no board outline. Preserve the original spacing and
// centre the placement origins on the fixture, without scaling or mirroring.
export function importJob(rows, mapping = {}, name = 'Placements.csv', artwork = undefined) {
  requireParts(rows);
  function offset(key) {
    const values = rows.map(p => p[key]);
    return pulseBoard[key] - (Math.min(...values) + Math.max(...values)) / 2;
  }
  const dx = artwork?.offsetX ?? offset('x'), dy = artwork?.offsetY ?? offset('y');
  const groups = feederGroups(rows);
  if (groups.length > slots.length) {
    throw Error('This job needs ' + groups.length + ' feeders. Both rails together have ' + slots.length + ' slots.');
  }
  const automatic = autoAssign(groups);
  return validateImport({ name, artwork, placements: rows.map(p => {
    const choice = mapping[p.group] ?? automatic[p.group];
    const { type, kind } = typeof choice === 'string'
      ? { type: choice, kind: p.suggested || packageType(choice) } : choice;
    return { ...p, x: p.x + dx, y: p.y + dy, type, kind, angle: nozzleAngle(kind, p.angle) };
  }) });
}

// Project both package rectangles onto the axes of each one. Testing all
// four directions allows close neighbours at arbitrary rotations.
function checkFit(part, lane, others, artwork) {
  const a = part.angle * Math.PI / 180;
  const u = [Math.cos(a), Math.sin(a)], v = [-u[1], u[0]];
  const dot = ([x, y], [dx, dy]) => x * dx + y * dy;
  const radius = axis => (Math.abs(dot(u, axis)) * lane.length + Math.abs(dot(v, axis)) * lane.depth) / 2;
  const rx = radius([1, 0]), ry = radius([0, 1]);
  if (Math.abs(part.x - pulseBoard.x) + rx > pulseBoard.width / 2 ||
      Math.abs(part.y - pulseBoard.y) + ry > pulseBoard.depth / 2) {
    throw Error(part.ref + ' extends beyond the 90 × 74 mm fixture. Check the export units.');
  }
  const delta = p => [p.x - part.x, p.y - part.y];
  if (artwork) {
    // Keep the plot origin. Recentering a sparse set of placements would
    // move every part away from the pads on the actual board.
    const inside = (x, y) => artworkContains(artwork, {
      x: part.x + u[0] * x + v[0] * y, y: part.y + u[1] * x + v[1] * y,
    });
    const w = lane.length / 2, h = lane.depth / 2;
    if (![0, w, -w].every(x => [0, h, -h].every(y => inside(x, y)))) {
      throw Error(part.ref + ' crosses the board edge or a cutout. Export the CSV and plots with the same origin.');
    }
  }
  for (const point of artwork?.fiducials ?? pulseFiducials) {
    const gap = axis => Math.max(0, Math.abs(dot(delta(point), axis)) - radius(axis));
    if (Math.hypot(gap(u), gap(v)) < 1.7) throw Error(part.ref + ' covers a fiducial.');
  }
  for (const other of others) {
    // Most pairs on a large board can be ruled out without projecting all four axes.
    if (Math.abs(other.part.x - part.x) >= rx + other.rx || Math.abs(other.part.y - part.y) >= ry + other.ry) continue;
    const d = delta(other.part);
    if ([u, v, ...other.axes].every(axis => Math.abs(dot(d, axis)) + 1e-8 < radius(axis) + other.radius(axis))) {
      throw Error(part.ref + ' overlaps ' + other.part.ref + '. Check positions and units.');
    }
  }
  others.push({ part, rx, ry, radius, axes: [u, v] });
}

// Apply exactly the same checks when restoring a saved job as when importing.
export function validateImport(job, restoring = false) {
  requireParts(job?.placements);
  if (!validText(job.name) || !job.name.trim()) throw Error('Check the board file name.');
  const artwork = job.artwork == null ? undefined : validateArtwork(job.artwork);
  const refs = new Set(), installed = new Map(), groups = new Map(), others = [];
  const placements = job.placements.map(p => {
    checkPart(p, refs);
    // Older jobs used one fixed package per slot and stored only the slot.
    const { ref, value, footprint, x, y, angle, type, kind = packageType(type) } = p;
    const expected = suggest(p);
    if (typeof kind !== 'string' || !Object.hasOwn(packages, kind)) throw Error('Choose a package for ' + ref + '.');
    // Keep deliberate substitutes in jobs saved before this footprint
    // was recognised. New CSV and ZIP imports always use the native part.
    const substitute = expected && expected !== kind;
    if (substitute && (!(restoring || p.substitute) ||
        ['resistor', 'led', 'capacitor', 'diode', 'ic', 'transistor'].includes(expected)))
      throw Error(ref + ' needs ' + packages[expected] + '.');
    const profile = profileFor(kind);
    const occupied = slotTypes(type, kind);
    if (!occupied.length) throw Error('Choose a feeder slot for ' + ref + '.' +
      (profile.width > 12 ? ' A 16 mm feeder needs two adjacent slots on the same rail.' : ''));
    const group = groupKey(p);
    for (const key of occupied) {
      const prev = installed.get(key);
      if (prev && (prev.group !== group || prev.kind !== kind))
        throw Error('Slot ' + slotFor(key).slot + ' can supply only one value and package.');
      installed.set(key, { group, kind });
    }
    if (groups.has(group) && groups.get(group) !== type) throw Error('Use a single feeder for ' + value + ' · ' + footprint + '.');
    groups.set(group, type);
    checkFit(p, profile, others, artwork);
    const part = { ref, value, footprint, x, y, angle, type, kind };
    return substitute ? { ...part, substitute: true } : part;
  });
  return artwork ? { name: job.name, placements, artwork } : { name: job.name, placements };
}
