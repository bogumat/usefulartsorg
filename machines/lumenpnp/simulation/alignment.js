// @ts-check
/** @typedef {{ x: number, y: number }} Point */
/** @typedef {Point & { angle: number }} ErrorPose */

export const centred = { x: 0, y: 0, angle: 0 };

// Simulated play in carrier pockets. A repeatable pattern makes a retry or
// reload reproduce the same part. Limit angular travel by package size so
// even the longest side stays inside the tape's 0.21 mm lateral clearance.
const offsets = [
  [.10, -.08, 10], [-.08, .10, -9], [.06, .09, -7],
  [-.10, -.05, 8], [.09, -.06, -8], [-.05, .09, 9],
];
/** @param {number} index @param {{length: number, depth: number}} lane */
export function pocketVariation(index, lane) {
  const [x, y, turn] = offsets[index % offsets.length];
  return { x, y, angle: turn / Math.max(lane.length, lane.depth) };
}

// At the camera the shaft has zero yaw. The ideal simulated measurement is
// the component centre relative to that shaft, including a taught pick's
// residual offset. The part stays rigidly attached as the shaft turns. To
// centre it over both the lens and the pad, cancel the *rotated* error.
/** @param {ErrorPose} error @param {number} target @param {Point} [calibrated] */
export function alignmentFor(error, target, calibrated = centred) {
  const x = error.x - calibrated.x, y = error.y - calibrated.y;
  const angle = error.angle;
  if (!x && !y && !angle) return;
  const turn = (target - angle) * Math.PI / 180;
  const c = Math.cos(turn), s = Math.sin(turn);
  return {
    measured: { x, y, angle },
    correction: { x: -x * c + y * s, y: -x * s - y * c, angle: -angle },
    target,
  };
}
