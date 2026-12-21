import { SaxesParser } from 'saxes';
import svgpath from 'svgpath';
import { dxfPaths } from './dxf.js';

export const maxVectorBytes = 1024 * 1024;
const maxPoints = 24000;
const simplify = 'Simplify the drawing before importing it.';
const px = 25.4 / 96;
const units = { px: 1, in: 96, mm: 1 / px, cm: 10 / px, pt: 96 / 72, pc: 16, q: .25 / px };
const identity = [1, 0, 0, 1, 0, 0];

function clean(path) {
  // Relative moves and arc endpoints can differ from an explicit closing
  // point by round-off. Keep exactly one return to the starting point.
  const same = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]) < 1e-8;
  const points = [];
  for (const point of path) {
    if (!points.length || !same(point, points.at(-1))) points.push(point);
  }
  if (points.length > 2 && same(points[0], points.at(-1))) points[points.length-1] = points[0];
  return points;
}

// Keep source geometry in mm until the final step. The workshop's size
// control is the diameter of a circle enclosing the centred artwork.
export function parseVector(text, filename) {
  if (typeof text !== 'string' || text.length > maxVectorBytes ||
      new TextEncoder().encode(text).length > maxVectorBytes) {
    throw Error('Choose an SVG or DXF up to 1 MiB.');
  }
  if (text.includes('\0')) throw Error('Use a text SVG or ASCII DXF.');
  const outlines = /\.svg$/i.test(filename) ? readSvg(text)
    : /\.dxf$/i.test(filename) ? dxfPaths(text.replace(/^\uFEFF/, '')) : null;
  if (!outlines) throw Error('Choose an SVG or DXF file.');
  const paths = outlines.map(clean).filter(p => p.length > 1);
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity, count = 0;
  for (const path of paths) for (const [x, y] of path) {
    if (++count > maxPoints) throw Error(simplify);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error('Invalid drawing coordinates.');
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const width = right - left, height = bottom - top;
  const cx = left + width / 2, cy = top + height / 2;
  let radius = 0;
  for (const path of paths) for (const [x, y] of path) {
    radius = Math.max(radius, Math.hypot(x - cx, y - cy));
  }
  if (!Number.isFinite(2 * radius) || radius <= 0) throw Error('No usable vector outlines found.');
  return {
    paths: paths.map(path => path.map(([x,y]) => [(x - cx) / radius, (y - cy) / radius])),
    size: 2 * radius, width, height,
  };
}

export function svgPaths(text) {
  return parseVector(text, 'drawing.svg').paths;
}

const scalar = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)([a-z]*)$/i;
function length(value) {
  const match = scalar.exec(value.trim());
  const unit = match?.[2].toLowerCase() || 'px';
  if (!match || !Object.hasOwn(units, unit) || !Number.isFinite(+match[1])) {
    throw Error('Use SVG lengths in pixels or physical units, without percentages.');
  }
  return +match[1] * units[unit];
}

function numbers(value) {
  return value.trim().split(/\s*,\s*|\s+/).map(s => {
    if (scalar.exec(s)?.[2] !== '' || !Number.isFinite(+s)) throw Error('Invalid SVG number.');
    return +s;
  });
}

// SVG affine matrices stored as [a, b, c, d, e, f], composed outer first.
function multiply([a,b,c,d,e,f], [u,v,w,z,x,y]) {
  return [a*u+c*v, b*u+d*v, a*w+c*z, b*w+d*z, a*x+c*y+e, b*x+d*y+f];
}

function viewport(attrs) {
  const w = attrs.width == null ? null : length(attrs.width);
  const h = attrs.height == null ? null : length(attrs.height);
  if ((w != null && w <= 0) || (h != null && h <= 0)) throw Error('Invalid SVG dimensions.');
  if (!attrs.viewBox) return [px, 0, 0, px, 0, 0];
  const box = numbers(attrs.viewBox);
  const [x, y, width, height] = box;
  if (box.length !== 4 || width <= 0 || height <= 0) throw Error('Invalid SVG viewBox.');
  let sx = px * (w != null ? w / width : h != null ? h / height : 1);
  let sy = h != null ? px * h / height : sx;
  const aspect = attrs.preserveAspectRatio?.trim() ?? 'xMidYMid meet';
  if (aspect !== 'none') {
    if (!/^x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?:\s+meet)?$/.test(aspect)) {
      throw Error('Use a plain SVG without viewport cropping.');
    }
    sx = sy = Math.min(sx, sy);
  }
  // Any alignment offset is an overall translation removed by centring.
  return [sx, 0, 0, sy, -x*sx, -y*sy];
}

function transformed(parent, value) {
  if (value == null) return parent;
  const re = /\s*([a-zA-Z]+)\s*\(([^()]*)\)\s*,?\s*/y;
  while (re.lastIndex < value.length) {
    const match = re.exec(value);
    if (!match) throw Error('Malformed SVG transform.');
    const args = numbers(match[2]);
    const [a, x = 0, y = 0] = args, n = args.length;
    const angle = a * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
    let matrix;
    if (match[1] === 'matrix' && n === 6) matrix = args;
    if (match[1] === 'translate' && n <= 2) matrix = [1, 0, 0, 1, a, x];
    if (match[1] === 'scale' && n <= 2) matrix = [a, 0, 0, n === 1 ? a : x, 0, 0];
    if (match[1] === 'rotate' && (n === 1 || n === 3)) {
      matrix = [c, s, -s, c, x - c*x + s*y, y - s*x - c*y];
    }
    if (match[1] === 'skewX' && n === 1) matrix = [1, 0, Math.tan(angle), 1, 0, 0];
    if (match[1] === 'skewY' && n === 1) matrix = [1, Math.tan(angle), 0, 1, 0, 0];
    if (!matrix) throw Error('Unsupported SVG transform.');
    parent = multiply(parent, matrix);
  }
  return parent;
}

const middle = (a,b) => [(a[0]+b[0])/2, (a[1]+b[1])/2];

// Subdivide in mm after applying all transforms. Measure against the finite
// chord so a curve that doubles back along a straight line keeps its turn.
function flatten(points, add, depth = 0) {
  const a = points[0], b = points.at(-1);
  const dx = b[0] - a[0], dy = b[1] - a[1], d2 = dx*dx + dy*dy;
  const flat = points.slice(1, -1).every(([x,y]) => {
    const t = d2 ? Math.max(0, Math.min(1, ((x-a[0])*dx + (y-a[1])*dy)/d2)) : 0;
    return Math.hypot(x-a[0]-t*dx, y-a[1]-t*dy) <= .01;
  });
  if (flat) return add(b);
  if (depth >= 18) throw Error(simplify);
  const left = [a], right = [b];
  while (points.length > 1) {
    points = points.slice(1).map((p, i) => middle(points[i], p));
    left.push(points[0]);
    right.unshift(points.at(-1));
  }
  flatten(left, add, depth + 1);
  flatten(right, add, depth + 1);
}

function outline(tag, attrs) {
  const get = (key, fallback = 0) => attrs[key] == null ? fallback : length(attrs[key]);
  if (tag === 'path') return attrs.d ?? '';
  if (tag === 'line') return 'M' + [get('x1'), get('y1')] + 'L' + [get('x2'), get('y2')];
  if (tag === 'polyline' || tag === 'polygon') {
    const points = numbers(attrs.points ?? '');
    if (points.length % 2 || points.length < 4) throw Error('Invalid SVG vertex list.');
    return 'M' + points.join(' ') + (tag === 'polygon' ? 'Z' : '');
  }
  if (tag === 'rect') {
    const x = get('x'), y = get('y'), w = get('width'), h = get('height');
    if (w <= 0 || h <= 0) throw Error('Invalid SVG rectangle.');
    const rx = Math.min(w/2, get('rx', get('ry'))), ry = Math.min(h/2, get('ry', get('rx')));
    if (rx < 0 || ry < 0) throw Error('Invalid SVG corner radius.');
    if (!rx || !ry) return 'M' + [x,y] + 'h' + w + 'v' + h + 'h' + -w + 'Z';
    const arc = 'A' + [rx, ry, 0, 0, 1] + ' ';
    return 'M' + [x+rx,y] + 'H' + (x+w-rx) + arc + [x+w,y+ry] +
      'V' + (y+h-ry) + arc + [x+w-rx,y+h] + 'H' + (x+rx) + arc + [x,y+h-ry] +
      'V' + (y+ry) + arc + [x+rx,y] + 'Z';
  }
  throw Error('Unsupported SVG element <' + tag + '>. Convert it to outlines first.');
}

function readSvg(text) {
  // Parse data only. No document, linked resources, scripts or external DTDs.
  const parser = new SaxesParser({ xmlns: true });
  const paths = [], stack = [];
  let points = 0, elements = 0, line;
  function add(p) {
    if (p.some(n => !Number.isFinite(n) || Math.abs(n) > 1e9)) throw Error('Invalid SVG coordinate.');
    if (++points > maxPoints) throw Error(simplify);
    line.push(p);
  }
  function start(p) {
    line = [];
    paths.push(line);
    add(p);
  }
  function path(data, matrix) {
    // Bound implicit command repetitions before the path library expands them.
    if (data.length > 256000 || /[rR]/.test(data)) throw Error('Use a simpler standard SVG path.');
    let params = 0;
    for (const [token] of data.matchAll(/[a-z]|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/gi)) {
      if (/[a-z]/i.test(token[0])) params = 0;
      else if (++params > 12000 || !Number.isFinite(+token)) throw Error(simplify);
    }
    const parsed = svgpath(data);
    if (parsed.err) throw Error('Invalid SVG path. ' + parsed.err);
    if (parsed.segments.length > maxPoints) throw Error(simplify);
    let closed = false;
    parsed.abs().unshort().unarc().matrix(matrix).iterate(([op,...p], i, x, y) => {
      // A drawing command immediately after Z starts another subpath.
      if (closed && op !== 'M' && op !== 'Z') start([x,y]);
      closed = op === 'Z';
      switch (op) {
        case 'M': start(p); break;
        case 'L': add(p); break;
        case 'H': add([p[0], y]); break;
        case 'V': add([x, p[0]]); break;
        case 'Q': case 'C': {
          const controls = [[x,y], p.slice(0,2), p.slice(2,4)];
          if (op === 'C') controls.push(p.slice(4));
          flatten(controls, add);
          break;
        }
        case 'Z': add(line[0]); break;
        default: throw Error('Unsupported SVG command ' + op + '.');
      }
    });
  }
  function ellipse(tag, attrs, [a,b,c,d,e,f]) {
    const x = length(attrs.cx ?? '0'), y = length(attrs.cy ?? '0');
    const rx = length((tag === 'circle' ? attrs.r : attrs.rx) ?? '0');
    const ry = tag === 'circle' ? rx : length(attrs.ry ?? '0');
    if (rx <= 0 || ry <= 0) throw Error('Invalid SVG radius.');
    const radius = Math.hypot(a*rx, b*rx, c*ry, d*ry);
    const angle = Math.min(Math.PI/36, 2*Math.acos(1 - Math.min(1, .01/radius)));
    const steps = 4 * Math.ceil(Math.PI / (2 * angle));
    if (!(steps > 0 && steps <= maxPoints)) throw Error(simplify);
    for (let i = 0; i < steps; i++) {
      const t = i * 2 * Math.PI / steps;
      const u = x + rx*Math.cos(t), v = y + ry*Math.sin(t);
      const p = [a*u + c*v + e, b*u + d*v + f];
      if (!i) start(p);
      else add(p);
    }
    add(line[0]);
  }
  parser.on('error', () => { throw Error('Malformed SVG on line ' + parser.line + '.'); });
  parser.on('doctype', () => { throw Error('Export a plain SVG without a DOCTYPE.'); });
  parser.on('processinginstruction', () => { throw Error('Use a plain SVG without processing instructions.'); });
  parser.on('opentag', node => {
    if (++elements > 3000 || stack.length > 32) throw Error(simplify);
    const tag = node.local, root = stack.length === 0;
    if (root && tag !== 'svg') throw Error('Expected an SVG document.');
    if (tag === 'style' || tag === 'script') throw Error('Remove stylesheets and scripts from the SVG.');
    const parent = stack.at(-1);
    stack.push(null);
    if (!root && (!parent || ['title','desc','metadata','defs','namedview'].includes(tag))) return;
    if (node.uri && node.uri !== 'http://www.w3.org/2000/svg') throw Error('Unsupported SVG namespace.');
    const attrs = Object.fromEntries(Object.entries(node.attributes).map(([k, attr]) => [k, attr.value]));
    const style = attrs.style ?? '';
    if (Object.keys(attrs).some(k => /^on[a-z]+$/i.test(k))) throw Error('Remove SVG event handlers.');
    if (attrs.display === 'none' || attrs.visibility === 'hidden' || Number(attrs.opacity) === 0 ||
        /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(style) ||
        /(?:^|;)\s*opacity\s*:\s*0(?:\.0*)?\s*(?:;|$)/i.test(style)) return;
    if (attrs['clip-path'] || attrs.mask || attrs['transform-origin'] ||
        /(?:^|;)\s*(?:clip-path|mask|transform(?:-origin)?)\s*:/i.test(style)) {
      throw Error('Flatten SVG clipping, masks and CSS transforms before importing.');
    }
    const matrix = root ? multiply(transformed(identity, attrs.transform), viewport(attrs))
      : transformed(parent, attrs.transform);
    stack[stack.length - 1] = matrix;
    if (root || tag === 'g') return;
    if (tag === 'circle' || tag === 'ellipse') ellipse(tag, attrs, matrix);
    else path(outline(tag, attrs), matrix);
  });
  parser.on('closetag', () => { stack.pop(); });
  parser.write(text).close();
  return paths;
}
