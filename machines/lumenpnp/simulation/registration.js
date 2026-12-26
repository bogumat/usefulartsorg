// @ts-check
/** @typedef {{ x: number, y: number }} Point */
/** @typedef {Point & { angle: number }} Offset */

export function defaultRegistration() {
  return { mount: { x: 0, y: 0, angle: 0 }, correction: { x: 0, y: 0, angle: 0 } };
}

/** @param {Offset} offset */
export function validMount(offset) {
  return !!offset && [offset.x, offset.y, offset.angle].every(n => Number.isFinite(n) && Math.abs(n) <= 2);
}

// A measured translation or rotation can just exceed the fixture's range.
// Only allow the small discrepancy possible with the two measured centres.
/** @param {{ mount: Offset, correction: Offset }} registration */
export function validRegistration(registration) {
  const { mount, correction } = registration ?? {};
  return validMount(mount) && !!correction &&
    [correction.x, correction.y, correction.angle].every(Number.isFinite) &&
    [mount.x - correction.x, mount.y - correction.y, mount.angle - correction.angle]
      .every(n => Math.abs(n) <= .35);
}

// Positive angles turn counterclockwise in machine XY. All board features
// rotate about the centre of the PCB, not the origin of the gantry.
/** @template {Point & {angle?: number}} T
 * @param {T} point @param {Point} centre @param {Offset} offset */
export function transform(point, centre, offset) {
  const theta = offset.angle * Math.PI / 180;
  const c = Math.cos(theta), s = Math.sin(theta);
  const dx = point.x - centre.x, dy = point.y - centre.y;
  const result = { ...point,
    x: centre.x + offset.x + c * dx - s * dy,
    y: centre.y + offset.y + s * dx + c * dy,
  };
  if (point.angle !== undefined) result.angle = point.angle + offset.angle;
  return result;
}

/** @param {Point} a @param {Point} b */
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// F1–F2 determines rotation. Match the two midpoints for translation,
// preserving true package spacing even if the measured baseline is short.
// F3 is reserved for an independent check of that rigid transform.
/** @param {{board: Point, fiducials: Point[]}} fixture @param {Point[]} readings */
export function measureRegistration({ board, fiducials }, readings) {
  const [a, b, check] = fiducials, [p, q, observed] = readings;
  const ax = b.x - a.x, ay = b.y - a.y;
  const px = q.x - p.x, py = q.y - p.y;
  const angle = Math.atan2(ax * py - ay * px, ax * px + ay * py) * 180 / Math.PI;
  const middle = transform({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, board, { x: 0, y: 0, angle });
  const correction = { x: (p.x + q.x) / 2 - middle.x, y: (p.y + q.y) / 2 - middle.y, angle };
  const residual = distance(observed, transform(check, board, correction));
  return { correction, residual };
}
