// Original mixed-package LED ring. Positions in machine mm.
import { origin } from './layout.js';

export const pulseBoard = { x: 97, y: 257, width: 90, depth: 74 };
const point = (x, y) => ({ x: pulseBoard.x + x, y: pulseBoard.y + y });
export const pulseFiducials = [point(-39, -31), point(39, -31), point(-39, 31)];

// Front rail slots 16–21. The 16-tooth sprocket engages a hole every 4 mm.
export const reelCentre = { y: 65, z: 458 };
export const reelRadius = 62, driveRadius = 16 * 4 / (2 * Math.PI), peelRadius = 2.22;
export const pickY = 36;
export const lanes = [
  { type: 'resistor', label: '330 Ω · 0603',   width: 8,  pitch: 4, height: .5,   length: 1.6, depth: .8 },
  { type: 'led', label: 'Amber LED · 0805',    width: 8,  pitch: 4, height: .8,   length: 2,   depth: 1.25 },
  { type: 'capacitor', label: '100 nF · 0805', width: 8,  pitch: 4, height: 1.1,  length: 2,   depth: 1.25 },
  { type: 'transistor', label: 'FET · SOT-23', width: 8,  pitch: 4, height: 1.1,  length: 2.9, depth: 2.8 },
  { type: 'diode', label: 'Diode · SOD-123',   width: 8,  pitch: 4, height: 1.25, length: 3.7, depth: 1.8 },
  { type: 'ic', label: 'Driver · SOIC-8',      width: 12, pitch: 8, height: 1.75, length: 4.9, depth: 6 },
].map((lane, i) => ({ ...lane, slot: 16 + i, x: origin.x + (3 + i) * 15.6 }));

export const pulsePlacements = [];
export const pulsePockets = [];
const used = new Map();
function add(type, prefix, x, y, angle) {
  const { x: feedX, pitch } = lanes.find(lane => lane.type === type);
  const i = used.get(type) ?? 0;
  used.set(type, i + 1);
  pulsePlacements.push({ type, ref: prefix + (i + 1), ...point(x, y), angle });
  // The loaded pockets are offset towards the reel. Every pickup is at
  // the same window, slightly off-centre to allow for the sprocket holes.
  pulsePockets.push({ x: feedX + .5, y: pickY, offset: i * pitch });
}

// Pair each large IC with a small bypass capacitor on the opposite tip.
for (const side of [-1, 1]) {
  add('ic', 'U', 6 * side, 0, -side * 90);
  add('capacitor', 'C', 12 * side, 0, 90);
}
for (const x of [-1, 1]) for (const y of [1, -1]) {
  add('transistor', 'Q', x * 33, y * 17, x === 1 ? -90 : 90);
  add('capacitor', 'C', x * 7, y * 9, 0);
}
for (const x of [-1, 1]) for (const y of [1, -1]) {
  add('diode', 'D', x * 33, y * 6, y === 1 ? 90 : -90);
}
for (let i = 0; i < 12; i++) {
  const a = i * Math.PI / 6, x = Math.sin(a), y = Math.cos(a);
  const tangent = i <= 6 ? -30 * i : 360 - 30 * i;
  add('led', 'LED', 26 * x, 26 * y, tangent);
  add('resistor', 'R', 19.5 * x, 19.5 * y, tangent);
}
