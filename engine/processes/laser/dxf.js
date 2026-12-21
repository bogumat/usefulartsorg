import { tau } from '../../mechanics/mechanics.js';

// $INSUNITS codes 0–16, in mm. A unitless drawing uses millimetres here.
const units = [1, 25.4, 304.8, 1609344, 1, 10, 1000, 1e6, .0000254, .0254, 914.4,
  1e-7, 1e-6, .001, 100, 10000, 100000];
const maxPoints = 24000;

function number(value) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(+value)) {
    throw Error('Missing or invalid DXF coordinate or parameter.');
  }
  return +value;
}
function field(groups, code) {
  let value;
  for (const [key, text] of groups) {
    if (key !== code) continue;
    if (value !== undefined) throw Error('Duplicate DXF group ' + code + '.');
    value = text;
  }
  return value;
}
const read = (groups, code, fallback) => number(field(groups, code) ?? fallback);

// Group 0 starts a record. Only model-space entities are geometry. A BLOCK,
// for instance, is a reusable definition, not an outline at the origin.
function drawing(text) {
  if (/\0|^AutoCAD Binary DXF/i.test(text)) throw Error('Export an ASCII DXF.');
  const lines = text.trim().split(/\r\n?|\n/);
  if (lines.length % 2) throw Error('Incomplete DXF group.');
  const records = [];
  for (let i = 0; i < lines.length; i += 2) {
    const code = lines[i].trim(), value = lines[i + 1].trim();
    if (!/^\d{1,4}$/.test(code)) throw Error('Invalid DXF group on line ' + (i + 1) + '.');
    if (+code === 999) continue;
    if (+code === 0) records.push({ type: value.toUpperCase(), groups: [] });
    else if (records.length) records.at(-1).groups.push([+code, value]);
    else throw Error('Expected a DXF section.');
  }
  const entities = [], hidden = new Set();
  let section, unit = 1;
  for (const record of records) {
    const { type, groups } = record;
    if (type === 'SECTION') {
      if (section || groups[0]?.[0] !== 2) throw Error('Invalid DXF section.');
      section = groups[0][1].toUpperCase();
      if (section === 'HEADER') {
        const i = groups.findIndex(([key, name]) => key === 9 && name === '$INSUNITS');
        if (i >= 0) {
          if (groups[i + 1]?.[0] !== 70) throw Error('Missing DXF $INSUNITS value.');
          unit = units[number(groups[i + 1][1])];
          if (!unit) throw Error('Unsupported DXF units. Export in millimetres.');
        }
      }
    } else if (type === 'ENDSEC') {
      if (!section) throw Error('Unexpected DXF section end.');
      section = null;
    } else if (type === 'EOF') {
      if (section || record !== records.at(-1)) throw Error('Unexpected DXF file end.');
    } else if (!section) throw Error('Expected a DXF section.');
    else if (section === 'ENTITIES') entities.push(record);
    else if (section === 'TABLES' && type === 'LAYER') {
      if (read(groups, 62, 7) < 0 || (read(groups, 70, 0) & 1)) {
        const name = field(groups, 2);
        if (!name) throw Error('Missing DXF layer name.');
        hidden.add(name.toUpperCase());
      }
    }
  }
  if (section) throw Error('Incomplete DXF section.');
  return { entities, unit, hidden };
}

function checkPlane(groups) {
  if ([30, 31, 38, 39, 210, 220].some(code => read(groups, code, 0) !== 0) || read(groups, 230, 1) !== 1) {
    throw Error('Flatten the DXF to the XY plane first.');
  }
}

function lightweight(groups) {
  const vertices = [];
  for (const [code, value] of groups) {
    if (code === 10) vertices.push([[code, value]]);
    if (code === 20 || code === 42) {
      if (!vertices.length || vertices.at(-1).length >= 3) throw Error('Invalid DXF vertex.');
      vertices.at(-1).push([code, value]);
    }
  }
  if (read(groups, 90, vertices.length) !== vertices.length) throw Error('Incorrect DXF vertex count.');
  return vertices;
}

// CAD exports often split a single outline into unordered lines and arcs.
// Only join complete cycles with exactly two edges per endpoint on one
// layer. Preserve open strokes and ambiguous junctions in source order.
function joinCycles(paths, layers) {
  const links = new Map(), visited = new Set();
  const ends = paths.map((path, i) => {
    // Ignore floating-point noise at the ends of arcs (units are mm).
    const key = ([x,y]) => JSON.stringify([layers[i], Math.round(x*1e6), Math.round(y*1e6)]);
    const a = key(path[0]), b = key(path.at(-1));
    if (a === b) return;
    for (const end of [a,b]) {
      if (!links.has(end)) links.set(end, []);
      links.get(end).push(i);
    }
    return [a,b];
  });
  for (let i = 0; i < paths.length; i++) {
    if (!ends[i] || visited.has(i)) continue;
    visited.add(i);
    let [start, end] = ends[i];
    if (links.get(start).length !== 2) continue;
    const chain = paths[i].slice(), joined = [];
    while (end !== start && links.get(end).length === 2) {
      const next = links.get(end).find(index => !visited.has(index));
      if (next === undefined) break;
      visited.add(next);
      joined.push(next);
      const [a,b] = ends[next];
      const forward = end === a;
      const points = forward ? paths[next] : paths[next].slice().reverse();
      chain.push(...points.slice(1));
      end = forward ? b : a;
    }
    if (end !== start || chain.length < 4) continue;
    chain[chain.length - 1] = chain[0];
    paths[i] = chain;
    for (const j of joined) paths[j] = null;
  }
  return paths.filter(Boolean);
}

export function dxfPaths(text) {
  const { entities, unit, hidden } = drawing(text);
  const paths = [], layers = [];
  let count = 0;
  const point = (groups, i = 0) => [read(groups, 10 + i) * unit, read(groups, 20 + i) * unit];
  function add(path, [x, y]) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error('Invalid DXF geometry.');
    if (++count > maxPoints) throw Error('Simplify the DXF to fewer than 24,000 points.');
    if (path.at(-1)?.[0] === x && path.at(-1)[1] === -y) return;
    path.push([x, -y || 0]);
  }
  // Work in DXF's Y-up frame until emitting points. Keep the chord error
  // below 0.01 mm and include the exact end vertex, even on a closed loop.
  function arc(path, cx, cy, r, start, sweep, end) {
    const angle = Math.min(tau / 72, 2 * Math.acos(1 - Math.min(1, .01 / r)));
    const steps = 4 * Math.ceil(Math.abs(sweep) / (4 * angle));
    if (!(steps > 0 && steps <= maxPoints)) throw Error('Invalid or oversized DXF arc.');
    for (let j = 1; j < steps; j++) {
      const a = start + sweep * j / steps;
      add(path, [cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    add(path, end);
  }
  function polyline(path, groups, vertices) {
    const flags = read(groups, 70, 0);
    if (![0, 1, 128, 129].includes(flags)) throw Error('Use plain 2D DXF polylines.');
    if (vertices.length < 2) throw Error('Incomplete DXF polyline.');
    const points = vertices.map(v => {
      checkPlane(v);
      if (read(v, 70, 0)) throw Error('Flatten fitted or 3D polylines first.');
      return point(v);
    });
    add(path, points[0]);
    for (let j = 0; j < points.length - 1 + (flags & 1); j++) {
      const [x, y] = points[j], end = points[(j + 1) % points.length];
      const bulge = read(vertices[j], 42, 0);
      if (!bulge) { add(path, end); continue; }
      // The signed bulge is tan(sweep / 4). The centre lies on the
      // perpendicular bisector of the chord, including for major arcs.
      const dx = end[0] - x, dy = end[1] - y;
      const k = (1 / bulge - bulge) / 4;
      const cx = x + dx / 2 - dy * k, cy = y + dy / 2 + dx * k;
      const r = Math.hypot(x - cx, y - cy);
      if (!r) throw Error('Invalid DXF bulge.');
      arc(path, cx, cy, r, Math.atan2(y - cy, x - cx), 4 * Math.atan(bulge), end);
    }
  }
  for (let i = 0; i < entities.length; i++) {
    const { type, groups } = entities[i];
    const vertices = [];
    if (type === 'POLYLINE') {
      while (entities[i + 1]?.type === 'VERTEX') vertices.push(entities[++i].groups);
      if (entities[++i]?.type !== 'SEQEND') throw Error('Incomplete DXF POLYLINE.');
    }
    const layer = field(groups, 8)?.toUpperCase() ?? '0';
    if (read(groups, 67, 0) || read(groups, 60, 0) || hidden.has(layer)) continue;
    checkPlane(groups);
    const path = [];
    if (type === 'LINE') {
      add(path, point(groups));
      add(path, point(groups, 1));
    } else if (type === 'CIRCLE' || type === 'ARC') {
      const [x, y] = point(groups), r = read(groups, 40) * unit;
      if (!(r > 0)) throw Error('Invalid DXF radius.');
      const a = type === 'ARC' ? read(groups, 50) : 0;
      const b = type === 'ARC' ? read(groups, 51) : 360;
      if (a === b || Math.abs(b - a) > 360) throw Error('Invalid DXF arc angles.');
      const start = a * tau / 360, sweep = (b > a ? b - a : b - a + 360) * tau / 360;
      const at = angle => [x + r * Math.cos(angle), y + r * Math.sin(angle)];
      const first = at(start);
      add(path, first);
      arc(path, x, y, r, start, sweep, sweep === tau ? first : at(start + sweep));
    } else if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
      polyline(path, groups, type === 'LWPOLYLINE' ? lightweight(groups) : vertices);
    } else throw Error('Unsupported DXF entity ' + type.slice(0, 30) + '. Export as 2D lines and arcs.');
    if (path.length < 2) throw Error('Empty DXF ' + type + '.');
    paths.push(path);
    layers.push(layer);
  }
  if (!paths.length) throw Error('No visible 2D outlines in the DXF.');
  return joinCycles(paths, layers);
}
