import { tau } from '../../mechanics/mechanics.js';

// The pivot is the inboard clamping screw. Transform the same polyline
// used by the insert mesh into the axial / radial plane of the bar.
export function outline(tool) {
  const r = tool.radius,
    parting = tool.shape === 'groove';
  const heel = parting ? 12.8 : 8.4;
  const count = tool.shape === 'turn' ? 2 : parting ? 1 : 48;
  const points = [];
  for (let i = 0; i <= count; i++) {
    const x = r * ((2 * i) / count - 1);
    points.push([x, tool.profile(Math.abs(x), r)]);
  }
  return [...points, [r * 0.88, heel], [-r * 0.88, heel]];
}

export function angledTool(tool, post, rack) {
  if (!post?.position) return tool;
  const theta = (post.position * tau) / 360;
  const c = Math.cos(theta),
    s = Math.sin(theta);
  const x = rack.mount[0] - post.spec.pivot[0],
    z = rack.mount[2] - post.spec.pivot[2];
  const points = outline(tool).map(([u, v]) => [(x + u) * c + (z + v) * s - x, (z + v) * c - (x + u) * s - z]);
  const lead = points.reduce((a, b) => (a[1] < b[1] ? a : b));
  const edges = points.map(([u, v], i) => {
    const [end, height] = points[(i + 1) % points.length];
    return { u, v, du: end - u, dv: height - v };
  });
  return { ...tool, edges, lead, radius: Math.max(...points.map(([u]) => Math.abs(u))) };
}

// At a fixed axial station, minimise radius along every insert edge
// throughout the feed. The minimum of each linear span is at its boundary.
export function angledEnvelope(x, dx, a, b, edges) {
  let best = Infinity;
  for (const { u, v, du, dv } of edges) {
    if (Math.abs(du) > 1e-9) {
      for (const t of [0, 1]) {
        const f = (x - u - dx * t) / du;
        if (f >= -1e-8 && f <= 1 + 1e-8) best = Math.min(best, (t ? b : a) + v + f * dv);
      }
    }
    if (dx) {
      for (const f of [0, 1]) {
        const t = (x - u - f * du) / dx;
        if (t >= -1e-8 && t <= 1 + 1e-8) best = Math.min(best, a + t * (b - a) + v + f * dv);
      }
    }
  }
  return best;
}
