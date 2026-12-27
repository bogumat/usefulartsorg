import { pulseBoard } from './pulse.js';
import { excellon, gerber } from './artwork-gerber.js';

// Only the original plots and small derived metadata travel with the job.
// Cache drawing commands by identity so dropdown changes never reparse them.
const plots = new WeakMap();
const limit = 1024 * 1024;
const labels = { edge: 'Edge.Cuts', copper: 'F.Cu', mask: 'F.Mask', silk: 'F.Silkscreen' };
const originError = () => Error('Check that the CSV, Gerbers and drills use the same origin.');
const openEdge = () => Error('Export one closed Edge.Cuts outline with separate, closed internal cutouts.');

function layerName(file, text) {
  // Use X2 metadata ahead of the filename. Ignore back, paste and inner layers.
  const kind = /TF\.FileFunction,([^*\n\r]+)/.exec(text)?.[1];
  if (kind) {
    if (kind.startsWith('Profile')) return 'edge';
    if (kind.startsWith('Copper,L1,Top')) return 'copper';
    if (kind.startsWith('Soldermask,Top')) return 'mask';
    if (kind.startsWith('Legend,Top')) return 'silk';
    return;
  }
  if (/\.(gm1|gko)$|edge[._-]cuts\.(gbr|ger)$/i.test(file)) return 'edge';
  if (/\.gtl$|f[._-]cu\.(gbr|ger)$/i.test(file)) return 'copper';
  if (/\.gts$|f[._-]mask\.(gbr|ger)$/i.test(file)) return 'mask';
  if (/\.gto$|f[._-]silk(?:s|screen)?\.(gbr|ger)$/i.test(file)) return 'silk';
}

export function parseArtwork(files, rows) {
  const decoder = new TextDecoder(), sources = { drills: [] };
  for (const [file, bytes] of Object.entries(files)) {
    if (!/\.(gbr|ger|gm1|gko|gtl|gts|gto|drl|xln)$/i.test(file)) continue;
    const text = decoder.decode(bytes);
    if (/\.(drl|xln)$/i.test(file)) {
      sources.drills.push(text);
      continue;
    }
    const name = layerName(file, text);
    if (!name) continue;
    if (sources[name] !== undefined) throw Error('Include only one ' + labels[name] + ' plot in the ZIP.');
    sources[name] = text;
  }
  const artwork = validateArtwork({ sources });
  for (const p of rows) {
    if (!artworkContains(artwork, { x: p.x + artwork.offsetX, y: p.y + artwork.offsetY })) throw originError();
  }
  return artwork;
}

function inside(contour, { x, y }) {
  let enclosed = false, a = contour.at(-1);
  for (const b of contour) {
    if ((a.y > y) !== (b.y > y) && x < a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y)) enclosed = !enclosed;
    a = b;
  }
  return enclosed;
}

export function artworkContains({ contours }, point) {
  return inside(contours[0], point) && !contours.some((loop, i) => i && inside(loop, point));
}

const key = p => p.x.toFixed(5) + ',' + p.y.toFixed(5);

// KiCad can emit every edge independently, in either direction. A valid
// perimeter has two incident segments per vertex, including the cutouts.
function outline(edges) {
  const ends = new Map(), remaining = new Set();
  let n = 0;
  for (const edge of edges) {
    const path = edge.paths[0];
    n += path.length;
    if (edge.fill || edge.clear || n > 3000) throw openEdge();
    remaining.add(path);
    for (const p of [path[0], path.at(-1)]) {
      const k = key(p);
      if (!ends.has(k)) ends.set(k, []);
      ends.get(k).push(path);
    }
  }
  if (!remaining.size || [...ends.values()].some(paths => paths.length !== 2)) throw openEdge();
  const loops = [];
  while (remaining.size) {
    let path = remaining.values().next().value;
    const loop = path.slice();
    remaining.delete(path);
    while (key(loop[0]) !== key(loop.at(-1))) {
      const k = key(loop.at(-1));
      path = ends.get(k).find(next => remaining.has(next));
      if (!path) throw openEdge();
      remaining.delete(path);
      const points = key(path[0]) === k ? path : path.slice().reverse();
      loop.push(...points.slice(1));
    }
    loop.pop();
    if (loop.length < 3) throw openEdge();
    loops.push(loop);
  }
  const area = loop => Math.abs(loop.reduce((sum, p, i) => {
    const q = loop[(i + 1) % loop.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0));
  loops.sort((a, b) => area(b) - area(a));
  if (!area(loops[0]) || loops.slice(1).some(loop => !inside(loops[0], loop[0]))) throw openEdge();
  return loops;
}

function markers({ copper, mask }, shift, width, height) {
  let spots = copper.filter(p => p.fiducial && !p.clear);
  if (spots.length < 3) {
    // Older plots omit aperture attributes. Look for a bare round copper
    // dot in the centre of a much larger round solder mask opening.
    const round = p => p.at && !p.clear && p.paths[0].length === 24;
    const radius = p => p.paths[0][0].x - p.at.x;
    const openings = new Set(mask.filter(p => round(p) && radius(p) >= 1.25).map(p => key(p.at)));
    spots = copper.filter(p => round(p) && radius(p) <= .75 && openings.has(key(p.at)));
  }
  if (spots.length >= 3) {
    const points = spots.map(p => shift(p.at)).sort((a, b) => a.y - b.y || a.x - b.x);
    const a = points[0], b = points[1];
    const c = points.find(p => Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) > 1);
    if (c) return { fiducials: [a, b, c], fallback: false };
  }
  // For boards without three markers use separate fixture tabs. Never
  // paint simulated copper over a user's tracks or cover a placement.
  const dx = width / 2 + 2, dy = Math.max(2, height / 2 - 3);
  const tab = (x, y) => ({ x: pulseBoard.x + x * dx, y: pulseBoard.y + y * dy });
  return { fiducials: [tab(-1, -1), tab(1, -1), tab(-1, 1)], fallback: true };
}

export function validateArtwork(artwork) {
  if (plots.has(artwork)) return artwork;
  const input = artwork?.sources;
  if (!input?.edge || !input.copper) throw Error('Include Edge.Cuts and F.Cu Gerbers alongside the placement CSV.');
  if (!Array.isArray(input.drills) || input.drills.length > 2) throw Error('Include one combined drill file or separate PTH and NPTH files.');
  const sources = { drills: [...input.drills] };
  for (const name of Object.keys(labels)) {
    if (input[name] !== undefined) sources[name] = input[name];
  }
  const texts = Object.values(sources).flat();
  if (texts.some(t => typeof t !== 'string') || texts.reduce((sum, t) => sum + t.length, 0) > limit) {
    throw Error('Choose up to 1 MiB of Gerber and drill data.');
  }
  const contours = outline(gerber(sources.edge));
  const xs = contours[0].map(p => p.x), ys = contours[0].map(p => p.y);
  const left = Math.min(...xs), bottom = Math.min(...ys);
  const width = Math.max(...xs) - left, height = Math.max(...ys) - bottom;
  if (width < 1 || height < 1 || width > pulseBoard.width + .0001 || height > pulseBoard.depth + .0001) {
    throw Error('The Edge.Cuts outline must fit the 90 × 74 mm fixture without scaling.');
  }
  const offsetX = pulseBoard.x - left - width / 2, offsetY = pulseBoard.y - bottom - height / 2;
  const shift = p => ({ x: p.x + offsetX, y: p.y + offsetY });
  const data = { copper: gerber(sources.copper), mask: sources.mask ? gerber(sources.mask) : [],
    silk: sources.silk ? gerber(sources.silk) : [] };
  if (!data.copper.length) throw Error('The F.Cu plot is empty.');
  const inBounds = p => p.x >= left - .01 && p.x <= left + width + .01 && p.y >= bottom - .01 && p.y <= bottom + height + .01;
  for (const layer of Object.values(data)) {
    if (layer.length && !layer.some(shape => inBounds(shape.paths[0][0]))) throw originError();
  }
  const holes = sources.drills.flatMap(excellon);
  if (holes.length > 512) throw Error('Use a board with at most 512 drill holes.');
  if (!holes.every(inBounds)) throw originError();
  const layers = Object.keys(labels).filter(name => sources[name]).map(name => labels[name]);
  if (holes.length) layers.push(holes.length + (holes.length === 1 ? ' drill' : ' drills'));
  const result = {
    sources, offsetX, offsetY, width, height, layers, ...markers(data, shift, width, height),
    contours: contours.map(loop => loop.map(shift)),
    holes: holes.map(p => ({ ...shift(p), radius: p.radius })),
  };
  plots.set(result, data);
  return result;
}

export function artworkPlots(artwork) {
  return plots.get(validateArtwork(artwork));
}
