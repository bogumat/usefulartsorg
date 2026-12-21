import { arc } from '../arc.js';

export const maxLaserGcodeBytes = 1024 * 1024;

// Read a complete block, including compact LightBurn lines like G1X4Y8S500.
// Dropping an unknown word could turn a non-laser operation into a burn.
function readBlock(raw, fail) {
  if (raw.length > 2048) fail('Line too long');
  const line = raw.replace(/\([^()]*\)|;.*/g, ' ').trim().toUpperCase();
  if (!line || line === '%') return;
  const block = { G:[], M:[] };
  const token = /\s*([A-Z])\s*([+-]?(?:\d+\.?\d*|\.\d+))/y;
  while (token.lastIndex < line.length) {
    const at = token.lastIndex;
    const match = token.exec(line);
    if (!match) fail('Invalid laser G-code near ' + line.slice(at,at+12));
    const key = match[1], value = Number(match[2]);
    if (!Number.isFinite(value) || Math.abs(value) > 1e9) fail('Invalid ' + key);
    if (key === 'G' || key === 'M') block[key].push(value);
    else {
      if (!'NXYIJRFSP'.includes(key)) fail('Unsupported ' + key + ' word. Use XY laser G-code.');
      if (key in block) fail('Repeated ' + key);
      block[key] = value;
    }
  }
  return block;
}

// These standalone xTool D1 setup commands do not describe motion.
// In particular M205's X/Y describe the bed and M106's S is the crosshair.
function deviceSetup({ G, M, N, ...args }) {
  if (G.length || M.length !== 1) return false;
  const keys = Object.keys(args).sort().join('');
  const flag = args.S === 0 || args.S === 1;
  switch (M[0]) {
    case 17: return !keys || (keys === 'S' && flag);
    case 18: case 101: return !keys;
    case 106: return keys === 'S' && flag;
    case 205: return (keys === 'XY' || (keys === 'SXY' && flag)) && args.X > 0 && args.Y > 0;
    default: return false;
  }
}

// Import powered XY paths only. Travel, positioning and auxiliary outputs
// are never replayed as machine instructions. Feed rates stay in mm/min.
export function parseLaserGcode(text, filename = '', maxPower = 1000) {
  if (typeof text !== 'string' || /\.3mf(?:\.gcode)?$/i.test(filename) || text.includes('\0'))
    throw Error('Use a plain-text XY laser G-code file.');
  if (text.length > maxLaserGcodeBytes || new TextEncoder().encode(text).length > maxLaserGcodeBytes)
    throw Error('Choose laser G-code up to 1 MiB.');
  if (!(maxPower >= 1 && maxPower <= 1000000 && Number.isFinite(maxPower)))
    throw Error('Invalid maximum laser power.');
  const state = { unit:1, relative:false, mode:0, absoluteCentre:false, origin:{X:0,Y:0} };
  let position = {X:0,Y:0,Z:0}, enabled = false, power = 0, speed = 0;
  let stroke, moves = 0;
  const strokes = [];
  const lines = text.split(/\r\n?|\n/);
  for (let i=0; i<lines.length; i++) {
    const fail = message => { throw Error('Line ' + (i+1) + ' · ' + message); };
    const block = readBlock(lines[i],fail);
    if (!block || deviceSetup(block)) continue;
    const groups = new Set();
    function once(group) {
      if (groups.has(group)) fail('Conflicting ' + group + ' commands');
      groups.add(group);
    }
    for (const g of block.G) {
      if ([0,1,2,3].includes(g)) { once('motion'); state.mode = g; }
      else if (g === 80) { once('motion'); state.mode = null; }
      else if (g === 20 || g === 21) { once('units'); state.unit = g === 20 ? 25.4 : 1; }
      else if (g === 90 || g === 91) { once('distance'); state.relative = g === 91; }
      else if (g === 90.1 || g === 91.1) { once('arc centre'); state.absoluteCentre = g === 90.1; }
      else if (g === 92) once('origin');
      else if (g === 4) once('dwell');
      else if (![17,40,49,54,94].includes(g)) fail('Unsupported laser command G' + g);
    }
    for (const m of block.M) {
      if ([3,4,5].includes(m)) { once('laser'); enabled = m !== 5; }
      else if (m === 2 || m === 30) once('end');
      // Air assist remains a simulator setting.
      else if (![7,8,9].includes(m)) fail('Unsupported laser command M' + m);
    }
    const { unit, relative, mode, origin } = state;
    if ('F' in block) {
      speed = block.F * unit;
      if (!(speed >= .01 && speed <= 100000)) fail('Invalid laser feed rate');
    }
    if ('S' in block) {
      if (block.S < 0 || block.S > maxPower) fail('Use S values from 0 to ' + maxPower);
      power = block.S * 100 / maxPower;
    }
    const powered = enabled && power > 0 && mode > 0;
    if (!powered) stroke = null;
    const coords = 'X' in block || 'Y' in block;
    const centre = 'I' in block || 'J' in block || 'R' in block;
    if (groups.has('dwell')) {
      if (coords || centre || groups.has('motion') || groups.has('origin') || !(block.P >= 0))
        fail('Use G4 P with seconds only');
      if (enabled && power && block.P) fail('Powered dwells are not supported');
    } else if ('P' in block) fail('Unexpected P word');
    if (groups.has('origin')) {
      if (!coords || centre || groups.has('motion')) fail('Use G92 with X or Y only');
      for (const axis of ['X','Y']) if (axis in block) origin[axis] = position[axis] - block[axis]*unit;
    } else if (coords || centre) {
      if (mode === null) fail('Select a motion after G80');
      const target = { ...position };
      for (const axis of ['X','Y']) if (axis in block)
        target[axis] = (relative ? position : origin)[axis] + block[axis]*unit;
      function add(point) {
        if (++moves > 50000) fail('Simplify the job to 50,000 moves or fewer');
        if (!(Math.max(Math.abs(point.X),Math.abs(point.Y)) <= 100000)) fail('Coordinate out of range');
        if (powered && (point.X !== position.X || point.Y !== position.Y)) {
          if (!speed) fail('Set a feed rate with F before marking');
          if (!stroke || stroke.power !== power || stroke.speed !== speed) {
            if (strokes.length >= 5000) fail('Simplify the job to 5,000 strokes or fewer');
            stroke = { points:[[position.X,position.Y]], power, speed };
            strokes.push(stroke);
          }
          stroke.points.push([point.X,point.Y]);
        }
        position = point;
      }
      if (mode === 2 || mode === 3) arc(position,target,block,state,i+1,add);
      else if (centre) fail('Unexpected arc centre');
      else add(target);
    }
    if (groups.has('end')) break;
  }
  if (!strokes.length) throw Error('No powered XY moves. Use M3 or M4, positive S and a feed move.');

  // Centre the actual artwork, excluding unpowered travel. Convert the
  // Cartesian Y axis only after sampling arcs in the source coordinate system.
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const { points } of strokes) for (const [x,y] of points) {
    x1 = Math.min(x1,x); y1 = Math.min(y1,y);
    x2 = Math.max(x2,x); y2 = Math.max(y2,y);
  }
  const cx = (x1+x2)/2, cy = (y1+y2)/2;
  let radius = 0;
  for (const { points } of strokes) for (const point of points) {
    point[0] -= cx;
    point[1] = cy - point[1];
    radius = Math.max(radius,Math.hypot(...point));
  }
  if (!(radius > 0 && Number.isFinite(radius))) throw Error('Invalid laser path dimensions.');
  return { strokes, width:x2-x1, height:y2-y1, size:2*radius };
}
