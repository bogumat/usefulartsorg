// Millimetres from the path centreline to either charred wall.
export const halfKerf = .125;

export function winding(points) {
  let area = 0;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1], [u, v] = points[i];
    area += x * v - y * u;
  }
  return Math.sign(area);
}

// Keep the closing vertex and edge order so depth[i] corresponds to the
// same stroke on the piece and on the surround. Negative offsets expand.
export function insetPolygon(points, distance = halfKerf) {
  const sign = winding(points) * Math.sign(distance);
  const count = points.length - 1, result = [];
  for (let i = 0; i < count; i++) {
    const [x, y] = points[i], [a, b] = points[(i + count - 1) % count], [u, v] = points[i + 1];
    const before = Math.hypot(x - a, y - b), after = Math.hypot(u - x, v - y);
    if (!before || !after) {
      result.push([x, y]);
      continue;
    }
    const px = (x - a) / before, py = (y - b) / before;
    const qx = (u - x) / after, qy = (v - y) / after;
    // Intersect the offset edges along the bisector. Keep acute mitres
    // within the 0.25 mm sheet clearance and avoid consuming short edges.
    const length = Math.hypot(px + qx, py + qy);
    const turn = Math.hypot(px - qx, py - qy);
    const reach = Math.min(2 * Math.abs(distance) / length, 2 * Math.abs(distance),
      .9 * Math.min(before, after) / turn);
    const scale = sign * reach / (length || 1);
    result.push([x - (py + qy) * scale, y + (px + qx) * scale]);
  }
  result.push(result[0]);
  return result;
}
