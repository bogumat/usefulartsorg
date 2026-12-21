import { tau } from '../mechanics/mechanics.js';

function fail(line, message) {
  throw Error('Line ' + line + ' · ' + message);
}

// XY arcs use signed R (negative for the major arc) or I/J centres.
// Split to a chord error under 0.01 mm, including helical Z moves.
export function arc(a, b, block, { mode, unit, absoluteCentre, origin }, line, add, tolerance = 0.025) {
  const direction = mode === 2 ? -1 : 1;
  const dx = b.X - a.X,
    dy = b.Y - a.Y;
  const chord = Math.hypot(dx, dy);
  let x, y;
  if ('R' in block) {
    if ('I' in block || 'J' in block) fail(line, 'Use either R or I/J');
    const r = block.R * unit;
    if (!chord || chord > 2 * Math.abs(r) + 1e-7) fail(line, 'Invalid arc radius');
    const k = (direction * Math.sign(r) * Math.sqrt(Math.max(0, r * r - (chord * chord) / 4))) / chord;
    x = a.X + dx / 2 - dy * k;
    y = a.Y + dy / 2 + dx * k;
  } else {
    if (!('I' in block || 'J' in block)) fail(line, 'Arc needs I/J or R');
    x = (absoluteCentre ? origin.X : a.X) + (block.I ?? 0) * unit;
    y = (absoluteCentre ? origin.Y : a.Y) + (block.J ?? 0) * unit;
  }
  const r = Math.hypot(a.X - x, a.Y - y);
  if (!Number.isFinite(r) || r < 1e-6 || Math.abs(Math.hypot(b.X - x, b.Y - y) - r) > tolerance) {
    fail(line, 'Arc endpoints do not match the centre');
  }
  const start = Math.atan2(a.Y - y, a.X - x);
  let sweep = Math.atan2(b.Y - y, b.X - x) - start;
  if (!chord) sweep = direction * tau;
  else if (sweep * direction <= 0) sweep += direction * tau;
  const count = Math.ceil(Math.abs(sweep) / Math.min(tau / 36, 2 * Math.acos(1 - Math.min(1, 0.01 / r))));
  if (!(count > 0 && count <= 50000)) fail(line, 'Arc too large');
  for (let i = 1; i < count; i++) {
    const t = i / count,
      angle = start + t * sweep;
    add({ X: x + r * Math.cos(angle), Y: y + r * Math.sin(angle), Z: a.Z + (b.Z - a.Z) * t }, count);
  }
  add(b, count);
}
