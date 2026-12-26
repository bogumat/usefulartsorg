// OpenPnP millimetres, X right, Y towards the back. The moving camera
// provides the XY datum. These offsets are nominal for the v4.2.0 profile.
export const nozzles = [
  { x: -23.544, y: -65.188, tip: 'N08' },
  { x: 23.922, y: -64.393, tip: 'N045' },
];
export const park = { x: 42.328, y: 411.916 };
export const camera = { x: 38.376, y: 154.632 };
export const maxX = 433, maxY = 487;
export const start = { x: 274, y: 370 };
export const travelZ = 31.5, boardZ = 18, stripZ = 20, partHeight = .5;

// In the workshop +Y is up and +Z faces the operator. The centre of
// the three plates is the origin in plan, 93 mm above the bench.
export const origin = { x: 218, y: 230, height: 54 };
export const worldX = x => x - origin.x;
export const worldZ = y => origin.y - y;
export const height = z => origin.height + z;

// A practice board with two seven-segment patterns. Position each 0603
// lengthwise along its segment. Angles are counterclockwise from +X.
export const board = { x: 218, y: 230, width: 70, depth: 46 };
export const fiducials = [[-30, -18], [30, -18], [-30, 18]]
  .map(([x, y]) => ({ x: board.x + x, y: board.y + y }));
const segments = [[0, 11, 0], [6, 5.5, 90], [6, -5.5, 90], [0, -11, 0],
  [-6, -5.5, 90], [-6, 5.5, 90], [0, 0, 0]];
export const placements = [-13, 13].flatMap((centre, digit) =>
  segments.map(([x, y, angle], i) => ({
    ref: 'R' + (1 + 7 * digit + i), x: board.x + centre + x, y: board.y + y, angle,
  })));
export const pockets = placements.map((_, i) => ({ x: 308, y: 256 - 4 * i }));
