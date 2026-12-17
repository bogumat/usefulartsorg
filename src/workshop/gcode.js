import { tau } from './mechanics.js';

// This is a simulator input, never sent to a controller. The built-in example
// is parsed, checked and executed exactly like a user-selected text file.
export function smileyProgram(height) {
  const lines = [`(Smiley medallion - simulator only)
(Top centre zero, stock thickness ${height} mm)
(Designed for a manually fitted 2 mm end mill)
G21 G17 G90 G94
S2400 M3
G0 Z2
(Face)
G0 X18 Y0
G1 Z-1 F180
G3 X18 Y0 I-18 J0 F480
G0 Z2
(Eyes)
G0 X-6 Y4
G1 Z-1 F180
G1 Y8 F360
G0 Z2
G0 X6 Y4
G1 Z-1 F180
G1 Y8 F360
G0 Z2
(Smile)
G0 X-10 Y-3
G1 Z-1 F180
G3 X10 Y-3 I10 J4 F420
G0 Z1
(Beaded rim)`];
  for (let i = 0; i < 28; i++) {
    const angle = (i * tau) / 28;
    const x = (20.5 * Math.cos(angle)).toFixed(3);
    const y = (20.5 * Math.sin(angle)).toFixed(3);
    lines.push(`G0 X${x} Y${y}`, 'G1 Z-0.6 F180', 'G0 Z1');
  }
  // Clear the centre first so the hole cannot release a separate plug.
  lines.push('(Hanging hole)', 'G0 X0 Y14');
  for (let z = 0; z < height; z += 1) {
    lines.push(`G1 Z-${Math.min(z + 1, height)} F120`, 'G1 X0.8 F240', 'G3 X0.8 Y14 I-0.8 J0', 'G1 X0');
  }
  return finishMedallion('Smiley.nc', lines, height);
}

export function compassProgram(height) {
  const lines = ['(Compass rose - simulator only)', '(Top centre zero, manually fit a 2 mm end mill)',
    'G21 G17 G90 G94', 'S2400 M3', 'G0 Z2', '(Eight points)'];
  const polar = (angle, radius) => `X${(Math.cos(angle) * radius).toFixed(3)} Y${(Math.sin(angle) * radius).toFixed(3)}`;
  lines.push('G0 X16 Y0', 'G1 Z-1 F160');
  for (let i = 1; i <= 16; i++) {
    lines.push('G1 ' + polar(i * tau / 16, i % 2 ? 6 : i % 4 ? 11 : 16) + ' F420');
  }
  lines.push('G0 Z1', 'G0 X2.5 Y0', 'G1 Z-1 F160', 'G3 X2.5 Y0 I-2.5 J0 F360', 'G0 Z1', '(Scale)');
  for (let i = 0; i < 24; i++) {
    const angle = i * tau / 24;
    lines.push('G0 ' + polar(angle, i % 3 ? 20 : 18.5), 'G1 Z-0.65 F160',
      'G1 ' + polar(angle, 20.5) + ' F360', 'G0 Z1');
  }
  return finishMedallion('Compass.nc', lines, height);
}

function finishMedallion(name, lines, height) {
  // Start the 23 mm radius off-axis so the last web breaks away from the
  // X/Y extrema used to measure the finished 44 mm disc.
  lines.push('G0 Z2', '(Outside profile - 2 mm stepdowns)', 'G0 X13.8 Y18.4');
  for (let z = 0; z < height; z += 2) {
    lines.push(`G1 Z-${Math.min(z + 2, height)} F120`, 'G3 X13.8 Y18.4 I-13.8 J-18.4 F480');
  }
  lines.push('G0 Z5', 'M5', 'M30');
  return { name, source: lines.join('\n'), suggestedTool: '2 mm end mill' };
}

export const maxBytes = 4 * 1024 * 1024;
const ids = ['X', 'Y', 'Z'];
const distance = (a, b) => Math.hypot(b.X - a.X, b.Y - a.Y, b.Z - a.Z);
function fail(line, message) {
  throw Error('Line ' + line + ' · ' + message);
}

// Consume the whole block. Never drop a bad word and then run the rest of
// the line as a continuation of the preceding motion.
function words(raw, line) {
  const text = raw
    .replace(/\([^()]*\)/g, '')
    .split(';', 1)[0]
    .toUpperCase()
    .trim();
  if (!text || text === '%') return;
  const block = { G: [], M: [] };
  const word = /\s*([A-Z])\s*([+-]?(?:\d+\.?\d*|\.\d+))/y;
  while (word.lastIndex < text.length) {
    const at = word.lastIndex;
    const match = word.exec(text);
    if (!match) fail(line, 'Invalid word near ' + text.slice(at, at + 12));
    const [, key, value] = match;
    if (!Number.isFinite(+value)) fail(line, 'Invalid ' + key);
    if (key === 'G' || key === 'M') block[key].push(+value);
    else {
      if (!'NOXYZIJRFSPT'.includes(key)) fail(line, 'Unsupported ' + key + ' word');
      if (key in block) fail(line, 'Repeated ' + key);
      block[key] = +value;
    }
  }
  return block;
}

// XY arcs use signed R (negative for the major arc) or I/J centres.
// Split to a chord error under 0.01 mm, including helical Z moves.
function arc(a, b, block, { mode, unit, absoluteCentre, origin }, line, add) {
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
  if (!Number.isFinite(r) || r < 1e-6 || Math.abs(Math.hypot(b.X - x, b.Y - y) - r) > 0.025) {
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
    add({ X: x + r * Math.cos(angle), Y: y + r * Math.sin(angle), Z: a.Z + (b.Z - a.Z) * t });
  }
  add(b);
}

// Check the whole coordinated move. Both endpoints can be clear while the
// diagonal between them passes through a clamp.
function crossesClamp(a, b, limits) {
  if (Math.min(a.Z, b.Z) >= limits.z) return false;
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      let lo = 0,
        hi = 1;
      function inside(p, q, limit) {
        if (p === q) return p >= limit;
        const t = (limit - p) / (q - p);
        if (p < q) lo = Math.max(lo, t);
        else hi = Math.min(hi, t);
        return hi >= lo;
      }
      if (
        inside(sx * a.X, sx * b.X, limits.x) &&
        inside(sy * a.Y, sy * b.Y, limits.y) &&
        inside(-a.Z, -b.Z, -limits.z)
      )
        return true;
    }
  return false;
}

export function planGcode(source, machine) {
  if (source.length > maxBytes) throw Error('Maximum program size is 4 MB');
  const { axes, drive, process, tool, spec } = machine;
  const origin = Object.fromEntries(ids.map(id => [id, axes[id].datum * axes[id].quantum]));
  const state = { origin, unit: 1, relative: false, absoluteCentre: false, mode: 0 };
  const blank = machine.workpiece ?? machine.blank;
  const surface = process.datum(blank).Z;
  // A stock zero inherited from manual mode may be half a dial division
  // either side of the actual surface. Keep the same zero on the readout.
  const division = axes.Z.spec.pitch / axes.Z.spec.divisions;
  const stockZero = Math.abs(origin.Z - surface) <= division / 2 + 1e-8;
  const floor = (stockZero ? origin.Z : surface) - blank.height;
  const limits = tool && process.clampLimits(blank, tool);
  const moves = [],
    notes = new Set();
  let position = machine.position,
    seconds = 0,
    feed = spec.cnc.feedRate;
  let speed = drive.target,
    spindle = true,
    firstSpindleCommand,
    moved = false;
  let toolNumber, installed;
  const lines = source.split(/\r\n?|\n/);
  for (let n = 1; n <= lines.length; n++) {
    const block = words(lines[n - 1], n);
    if (!block) continue;
    const error = message => fail(n, message);
    const groups = new Set();
    function once(name) {
      if (groups.has(name)) error('Conflicting ' + name + ' commands');
      groups.add(name);
    }
    for (const g of block.G) {
      if ([0, 1, 2, 3].includes(g)) {
        once('motion');
        state.mode = g;
      } else if (g === 4) once('dwell');
      else if (g === 20 || g === 21) {
        once('unit');
        state.unit = g === 20 ? 25.4 : 1;
      } else if (g === 90 || g === 91) {
        once('distance');
        state.relative = g === 91;
      } else if (g === 90.1 || g === 91.1) {
        once('arc centre');
        state.absoluteCentre = g === 90.1;
      } else if (g === 80) {
        once('motion');
        state.mode = null;
      }
      // XY plane, compensation off, first work offset, feed per minute.
      else if (![17, 40, 49, 54, 94].includes(g)) error('Unsupported G' + g);
    }
    const { unit, mode, relative } = state;
    if ('F' in block) {
      feed = block.F * unit;
      if (!(feed > 0 && Number.isFinite(feed))) error('Invalid feed rate');
    }
    if ('S' in block) {
      if (block.S < 0) error('Invalid spindle speed');
      speed = block.S;
      const [min, max] = drive.spec.range;
      if (speed && (speed < min || speed > max)) notes.add('RPM limited to ' + min + '–' + max);
    }
    if ('T' in block) {
      if (!Number.isInteger(block.T) || block.T < 0) error('Invalid tool number');
      toolNumber = block.T;
      notes.add('Uses the fitted cutter');
    }
    let end = false,
      hold = false;
    for (const m of block.M) {
      if (m === 3 || m === 5) {
        once('spindle');
        firstSpindleCommand ??= moves.length;
        spindle = m === 3;
      } else if (m === 0 || m === 1) hold = true;
      else if (m === 2 || m === 30) end = true;
      else if (m === 6) {
        if (installed !== undefined && installed !== toolNumber) error('Multiple tools are not supported');
        installed = toolNumber ?? 0;
        notes.add('Uses the fitted cutter');
      } else if (m === 7 || m === 8 || m === 9) notes.add('Coolant ignored');
      else error('Unsupported M' + m);
    }
    function append(to, time, type) {
      if (moves.length >= 150000) error('Too many moves');
      if (!Number.isFinite(time) || !Number.isFinite(seconds + time)) error('Invalid duration');
      seconds += time;
      moves.push({ from: position, to, seconds: time, line: n, type, rpm: spindle ? speed : 0 });
      position = to;
    }
    function add(to) {
      for (const id of ids) {
        const { minTicks, maxTicks, quantum } = axes[id];
        const goal = Math.round(to[id] / quantum);
        if (!Number.isFinite(goal) || goal < minTicks || goal > maxTicks) error(id + ' travel exceeded');
      }
      if (to.Z < floor - axes.Z.quantum / 2) error('Below the table');
      if (limits && crossesClamp(position, to, limits)) error('Step clamp in the way');
      const d = distance(position, to);
      if (!d) return;
      moved = true;
      append(to, (d * 60) / (mode === 0 ? spec.cnc.jogRate : feed), mode === 0 ? 'rapid' : 'feed');
    }
    const coords = ids.some(id => id in block);
    const centre = 'I' in block || 'J' in block || 'R' in block;
    if (groups.has('dwell')) {
      if (coords || centre || groups.has('motion') || !(block.P >= 0)) error('Use G4 P with seconds');
      append(position, block.P, 'dwell');
    } else if ('P' in block) error('Unexpected P word');
    if (coords || centre) {
      if (mode === null) error('Select a motion after G80');
      const to = { ...position };
      for (const id of ids) if (id in block) to[id] = (relative ? position : origin)[id] + block[id] * unit;
      if (mode === 2 || mode === 3) arc(position, to, block, state, n, add);
      else if (centre) error('Unexpected arc centre');
      else add(to);
    }
    if (end) break;
    if (hold) append(position, 0, 'hold');
  }
  if (!moved) throw Error('No movement in program');
  // A bare toolpath from a sender often has no spindle commands at all.
  if (firstSpindleCommand !== undefined) {
    for (let i = 0; i < firstSpindleCommand; i++) moves[i].rpm = 0;
  } else notes.add('Automatic spindle');
  return { moves, seconds, notes: [...notes], origin, stockZero };
}

// Interpolate the three screws on one clock, quantising only at the axis.
// Complete each intervening segment, even when a fast frame spans a whole
// arc or a retract. This keeps the swept stock path intact at any speed.
export class ProgramRun {
  constructor(plan) {
    this.plan = plan;
    this.index = this.time = this.elapsed = 0;
    this.paused = false;
  }
  get current() {
    return this.plan.moves[this.index];
  }
  pause(machine) {
    this.paused = true;
    machine.drive.stop();
  }
  advance(machine, dt) {
    const { axes, drive, stock, tool, process } = machine;
    const tip = p => {
      const point = process.point(p, axes.Z.increment);
      if (this.plan.stockZero) {
        // The inherited dial zero can be several motor steps off the physical
        // surface. Honour both stock faces at the corresponding work Z steps.
        const depth = this.plan.origin.Z - p.Z;
        if (depth === 0) point.y = stock.spec.height;
        if (Math.abs(depth - stock.spec.height) <= axes.Z.quantum / 2 + 1e-8) point.y = 0;
      }
      return point;
    };
    // Bound the work of a frame even for a file of sub-step moves.
    for (let i = 0; i < 512 && dt > 0 && !this.paused; i++) {
      const { from, to, type, seconds, rpm, line } = this.current;
      if (type === 'hold') {
        this.index++;
        if (this.current) {
          this.pause(machine);
          return;
        }
      } else {
        if (rpm) drive.setSpeed(rpm);
        drive.setMode(rpm ? 'on' : 'off');
        const slice = Math.min(dt, seconds - this.time);
        drive.advance(slice);
        this.time += slice;
        this.elapsed += slice;
        dt -= slice;
        if (type !== 'dwell') {
          const t = this.time >= seconds ? 1 : this.time / seconds;
          const before = tip(machine.position);
          const target = {};
          for (const id of ids) {
            const axis = axes[id];
            target[id] = axis.ticksAt(from[id] + t * (to[id] - from[id])) * axis.quantum;
          }
          const after = tip(target);
          const cutting = type === 'feed' && machine.canCut;
          const lifting = before.x === after.x && before.z === after.z && after.y >= before.y;
          if (!cutting && !lifting && stock.blocks(before, after, tool)) {
            machine.stop();
            machine.message = 'Line ' + line + (type === 'rapid' ? ' · Rapid into stock' : ' · Spindle off');
            return;
          }
          for (const id of ids) axes[id].moveTo(target[id]);
          if (cutting) {
            stock.previous = before;
            machine.cut(after);
            if (!machine.job) return; // Offcut released
          }
        }
        if (this.time < seconds) return;
        this.index++;
        this.time = 0;
      }
      if (!this.current) {
        machine.stop();
        machine.message = 'Program complete';
        return;
      }
    }
  }
}
