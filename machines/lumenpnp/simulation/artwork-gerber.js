import { tau } from '../../../engine/mechanics/mechanics.js';

// KiCad plots use absolute XY, with +Y up just like its placement CSV.
// Interpret only the commands we can draw. Macro expressions are never run.
const invalid = () => Error('Invalid Gerber geometry. Check plot units, apertures and coordinates.');
const unsupported = () => Error('Unsupported Gerber command. Plot with KiCad in absolute coordinates and disable aperture macros.');

function number(value) {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value) || Math.abs(Number(value)) > 100000) throw invalid();
  return Number(value);
}

function circle({ x, y }, r, n = 24, angle = 0) {
  return Array.from({ length: n }, (_, i) => {
    const a = angle + tau * i / n;
    return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
  });
}

// Express flashes as filled polygons, with round strokes for rounded
// corners and oval lands. The shape never depends on placement CSV data.
function flash({ type, args, fiducial }, at, unit) {
  const { x, y } = at;
  const [w, h] = args.map(n => n * unit);
  if (!(w > 0 && w <= 200)) throw invalid();
  let points, stroke = 0;
  if (type === 'C') {
    points = circle(at, w / 2);
  } else if (type === 'P') {
    if (!Number.isInteger(args[1]) || args[1] < 3 || args[1] > 12) throw invalid();
    points = circle(at, w / 2, args[1], (args[2] ?? 0) * tau / 360);
  } else if (type === 'R' || type === 'O') {
    if (!(h > 0 && h <= 200)) throw invalid();
    if (type === 'O' && w === h) return { paths: [circle(at, w / 2)], stroke, fill: true, at, fiducial };
    stroke = type === 'O' ? Math.min(w, h) : 0;
    const a = (w - stroke) / 2, b = (h - stroke) / 2;
    points = [{ x: x - a, y: y - b }, { x: x + a, y: y - b }, { x: x + a, y: y + b }, { x: x - a, y: y + b }];
  } else if (type === 'RoundRect' && (args.length === 9 || args.length === 10)) {
    // KiCad supplies the radius and four corner centres, already rotated.
    stroke = 2 * w;
    const angle = (args[9] ?? 0) * tau / 360, c = Math.cos(angle), s = Math.sin(angle);
    points = [1, 3, 5, 7].map(i => ({
      x: x + unit * (c * args[i] - s * args[i + 1]),
      y: y + unit * (s * args[i] + c * args[i + 1]),
    }));
  } else throw unsupported();
  const paths = [points];
  const holeIndex = { C: 1, R: 2, O: 2, P: 3 }[type];
  if (holeIndex && args[holeIndex]) {
    if (stroke || args.length > holeIndex + 1) throw unsupported();
    paths.push(circle(at, args[holeIndex] * unit / 2));
  }
  return { paths, stroke, fill: true, at, fiducial };
}

function arc(start, end, i, j, clockwise) {
  const x = start.x + i, y = start.y + j, radius = Math.hypot(i, j);
  if (!(radius > 0 && radius <= 10000) || Math.abs(Math.hypot(end.x - x, end.y - y) - radius) > .01) throw invalid();
  const from = Math.atan2(-j, -i);
  let turn = Math.atan2(end.y - y, end.x - x) - from;
  if (clockwise && turn >= 0) turn -= tau;
  if (!clockwise && turn <= 0) turn += tau;
  const steps = Math.max(2, Math.ceil(Math.abs(turn) / tau * 96));
  const points = [start];
  for (let k = 1; k < steps; k++) {
    const a = from + turn * k / steps;
    points.push({ x: x + Math.cos(a) * radius, y: y + Math.sin(a) * radius });
  }
  points.push(end);
  return points;
}

export function gerber(source) {
  const apertures = new Map(), shapes = [];
  let here, tool, region, scaleX, scaleY, unit, mode = 1, fiducial = false, clear = false, points = 0;
  function add(shape) {
    shapes.push({ ...shape, clear });
  }
  // Modern KiCad uses leading-zero suppression and explicit D01/D02/D03.
  for (const raw of source.replace(/%AM[^%]*%/g, '').replaceAll('%', '').split('*')) {
    let cmd = raw.trim();
    if (!cmd || /^(?:G0?4\b|TF|TO|G75$|G90$)/.test(cmd)) continue;
    if (cmd.length > 512) throw unsupported();
    if (cmd === 'M02') break;
    if (cmd === 'MOMM' || cmd === 'MOIN') {
      unit = cmd === 'MOMM' ? 1 : 25.4;
      continue;
    }
    const format = /^FSLAX\d(\d)Y\d(\d)$/.exec(cmd);
    if (format) {
      scaleX = 10 ** -Number(format[1]);
      scaleY = 10 ** -Number(format[2]);
      continue;
    }
    if (/^(TA|TD)/.test(cmd)) {
      fiducial = cmd.startsWith('TA.AperFunction,FiducialPad');
      continue;
    }
    if (cmd === 'LPD' || cmd === 'LPC') {
      clear = cmd === 'LPC';
      continue;
    }
    const aperture = /^ADD(\d+)([A-Za-z_]\w*),(.+)$/.exec(cmd);
    if (aperture) {
      apertures.set(+aperture[1], { type: aperture[2], args: aperture[3].split('X').map(number), fiducial });
      continue;
    }
    if (cmd === 'G36') {
      if (region) throw invalid();
      region = [];
      continue;
    }
    if (cmd === 'G37') {
      if (!region?.length || region.some(path => path.length < 3)) throw invalid();
      add({ paths: region, stroke: 0, fill: true });
      region = null;
      continue;
    }
    const select = /^(?:G54)?D(\d+)$/.exec(cmd);
    if (select && +select[1] >= 10) {
      tool = apertures.get(+select[1]);
      if (!tool) throw invalid();
      continue;
    }
    const interpolation = /^G0?([123])/.exec(cmd);
    if (interpolation) {
      mode = +interpolation[1];
      cmd = cmd.slice(interpolation[0].length);
      if (!cmd) continue;
    }
    const op = /^(?:X([+-]?\d+))?(?:Y([+-]?\d+))?(?:I([+-]?\d+))?(?:J([+-]?\d+))?D0?([123])$/.exec(cmd);
    if (!op || !unit || !scaleX) throw unsupported();
    const next = { x: op[1] ? +op[1] * scaleX * unit : here?.x, y: op[2] ? +op[2] * scaleY * unit : here?.y };
    if (!(Math.abs(next.x) <= 10000 && Math.abs(next.y) <= 10000)) throw invalid();
    if (op[5] === '3') {
      if (!tool || region) throw invalid();
      add(flash(tool, next, unit));
      points += 32;
    } else if (op[5] === '2') {
      if (region) region.push([next]);
    } else {
      if (!here) throw invalid();
      const path = mode === 1 ? [here, next]
        : arc(here, next, +(op[3] || 0) * scaleX * unit, +(op[4] || 0) * scaleY * unit, mode === 2);
      if (region) {
        if (!region.length) region.push([here]);
        region.at(-1).push(...path.slice(1));
      } else {
        const stroke = tool?.args[0] * unit;
        if (tool?.type !== 'C' || !(stroke > 0 && stroke <= 200)) throw unsupported();
        add({ paths: [path], stroke, fill: false });
      }
      points += path.length;
    }
    if (points > 60000) throw Error('Gerber layer has too many drawing operations.');
    here = next;
  }
  if (region || !unit || !scaleX) throw invalid();
  return shapes;
}

// KiCad Excellon, with a shared drill/place origin and decimal output.
export function excellon(source) {
  const tools = new Map(), holes = [];
  let unit, radius;
  for (const line of source.split(/\r?\n/)) {
    const cmd = line.split(';')[0].trim();
    if (!cmd || /^(?:M48|%|G90|G05|M95|FMAT,2)$/.test(cmd)) continue;
    if (cmd === 'M30') break;
    if (cmd.length > 128) throw Error('Invalid Excellon command.');
    if (/^(METRIC|INCH)\b/.test(cmd)) {
      unit = cmd.startsWith('METRIC') ? 1 : 25.4;
      continue;
    }
    const tool = /^T(\d+)(?:C([\d.]+))?$/.exec(cmd);
    if (tool) {
      if (tool[2]) tools.set(+tool[1], number(tool[2]) * unit / 2);
      else radius = tools.get(+tool[1]);
      continue;
    }
    const hit = /^X([+-]?[\d.]+)Y([+-]?[\d.]+)$/.exec(cmd);
    if (!hit || !(radius > 0 && radius < 50) || !cmd.includes('.')) {
      throw Error('Export Excellon drills in decimal format, with round holes and absolute coordinates.');
    }
    holes.push({ x: number(hit[1]) * unit, y: number(hit[2]) * unit, radius });
    if (holes.length > 512) throw Error('Use a board with at most 512 drill holes.');
  }
  return holes;
}
