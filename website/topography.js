// Terrain noise and Original palette adapted from ff.bio’s EVA-UI EvaTopoMap.
// Copyright (c) EVA-UI authors and contributors. MIT, see src/evangelion/LICENSE.
function hash2D(ix, iz, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x, z, seed) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x, z, seed, octaves) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, z * freq, seed + i * 31);
    norm += amp;
    freq *= 2.04;
    amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0;
}

function ridgedFbm2D(x, z, seed, octaves) {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.15;
  let weight = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, z * freq, seed + i * 53) * 2 - 1;
    let signal = 1 - Math.abs(n);
    signal *= signal * weight;
    weight = Math.max(0.15, Math.min(1, signal * 1.85));
    sum += signal * amp;
    norm += amp;
    freq *= 2.12;
    amp *= 0.48;
  }
  return norm > 0 ? sum / norm : 0;
}

// Shape the terrain around the model. A stable seed keeps the card and its
// full-page view on the same piece of terrain, independent of catalogue order.
function elevation(x, z, seed) {
  const u = x + .28 * (fbm2D(x * 2, z * 2, seed + 17, 3) - .5);
  const v = z + .32 * (fbm2D(x * 2, z * 2, seed + 41, 3) - .5);
  const ridge = ridgedFbm2D(u * 1.65, v * 1.65, seed, 3);
  const peak = (dx, dz, w, d) => Math.exp(-((dx / w) ** 2 + (dz / d) ** 2));
  const relief = .93 * peak(u + .88, v + .18 - .42 * (u + .88), .53, .41)
    + .84 * peak(u - .76, v + .30 + .60 * (u - .76), .48, .42)
    + .83 * peak(u - .51, v - 1.16, .92, .47)
    + .58 * peak(u + .56, v + 1.2, .95, .55);
  return relief * (.85 + .24 * ridge) + .16 * ridge;
}

// Intersect each triangular face with the horizontal contour planes. Adjacent
// faces share their projected edge points, including along the curved mesh.
function contours(a, b, c, paths) {
  if (a.h > b.h) [a, b] = [b, a];
  if (b.h > c.h) [b, c] = [c, b];
  if (a.h > b.h) [a, b] = [b, a];
  for (let level = Math.floor(a.h) + 1; level <= c.h; level++) {
    const path = paths[level % 4 === 0 ? 1 : 0];
    const t = (level - a.h) / (c.h - a.h);
    path.moveTo(a.x + t * (c.x - a.x), a.y + t * (c.y - a.y));
    const end = level <= b.h ? a : c;
    const s = (level - end.h) / (b.h - end.h);
    path.lineTo(end.x + s * (b.x - end.x), end.y + s * (b.y - end.y));
  }
}

function draw(canvas, seed, w, h, dpr) {
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const span = Math.min(w, h);
  const spacing = Math.max(16, Math.min(38, span / 16));
  const cols = Math.ceil(1.34 * w / spacing) * 6;
  const rows = Math.ceil(1.5 * h / spacing) * 6;
  const bands = Math.min(26, Math.round(10 + span / 52));
  const wire = new Path2D(), ticks = new Path2D();
  const lines = [new Path2D(), new Path2D()];
  let previous;
  for (let row = 0; row <= rows; row++) {
    const z = row / rows * 2.68 - 1.18;
    const points = [];
    for (let col = 0; col <= cols; col++) {
      const u = (col / cols - .5) * 2.68;
      const y = elevation(u, z, seed);
      const x = w * (.5 + .5 * u * (1 + .18 * z) + .035 * z);
      const screenY = h * (.5 + .5 * z) - span * .19 * y;
      const point = { x, y: screenY, h: y * bands };
      points.push(point);
      if (col && row) {
        contours(previous[col - 1], previous[col], point, lines);
        contours(previous[col - 1], points[col - 1], point, lines);
      }
      if (row % 6 === 0 && col) {
        wire.moveTo(points[col - 1].x, points[col - 1].y);
        wire.lineTo(x, screenY);
      }
      if (col % 6 === 0 && row) {
        wire.moveTo(previous[col].x, previous[col].y);
        wire.lineTo(x, screenY);
      }
      if (row % 24 === 0 && col % 24 === 0 && y < .4) {
        ticks.moveTo(x - 3, screenY); ticks.lineTo(x + 3, screenY);
        ticks.moveTo(x, screenY - 3); ticks.lineTo(x, screenY + 3);
      }
    }
    previous = points;
  }
  ctx.lineCap = 'round';
  function stroke(path, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(path);
  }
  stroke(wire, '#1aad4748', .8);
  stroke(lines[0], '#38f07078', .88);
  stroke(lines[1], '#38f0701e', 3.6);
  stroke(lines[1], '#8affad99', 1.15);
  stroke(ticks, '#e0ffea96', 1);
}

// One static 2D layer per viewport, separate from the animated WebGL model.
export function observeTerrain(canvas, id) {
  let seed = 0;
  for (const char of id) seed = Math.imul(31, seed) + char.charCodeAt(0);
  // Hiding the gallery leaves its canvas pixels intact for the return trip.
  let width, height, density;
  const observer = new ResizeObserver(() => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!w || !h || (width === w && height === h && density === dpr)) return;
    draw(canvas, seed, w, h, dpr);
    width = w;
    height = h;
    density = dpr;
  });
  observer.observe(canvas);
  return () => observer.disconnect();
}
