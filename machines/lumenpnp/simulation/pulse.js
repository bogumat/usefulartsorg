// Pulse 12 Rev B. Hardware placement parity is checked against KiCad in tests.
import { origin } from './layout.js';

export const pulseBoard = { x: 97, y: 257, width: 90, depth: 74 };
const point = (x, y) => ({ x: pulseBoard.x + x, y: pulseBoard.y + y });
export const pulseFiducials = [point(-39, -31), point(39, -31), point(-39, 31)];

// Front rail slots 16–23. The 16-tooth sprocket engages a hole every 4 mm.
export const reelCentre = { y: 65, z: 458 };
export const reelRadius = 62, driveRadius = 16 * 4 / (2 * Math.PI), peelRadius = 2.22;
export const pickY = 36;
export const packages = {
  resistor: 'R 0603', led: 'LED 0805', capacitor: 'C 0805', transistor: 'SOT-23', diode: 'SOD-123', ic: 'SOIC-8',
};
const resistor = { width: 8, pitch: 4, height: .5, length: 1.6, depth: .8, paper: true };
export const lanes = [
  { ...resistor, type: 'resistor', code: '330R', value: '330R', label: '330 Ω · 0603' },
  { type: 'led', code: 'LED', value: 'Amber', label: 'Amber LED · 0805',
    width: 8, pitch: 4, height: .7, length: 2, depth: 1.25, paper: true },
  { type: 'capacitor', code: '1uF', value: '1uF', label: '1 µF · 0805',
    width: 8, pitch: 4, height: 1.25, length: 2, depth: 1.25, paper: true },
  { type: 'transistor', code: 'FET', value: 'AO3400A', label: 'AO3400A · SOT-23',
    width: 8, pitch: 4, height: 1.1, length: 2.9, depth: 2.8 },
  { type: 'diode', code: 'SOD', value: 'B5819W', label: 'B5819W · SOD-123',
    width: 8, pitch: 4, height: 1.25, length: 3.7, depth: 1.8 },
  { type: 'ic', code: 'SOIC', value: 'TLC555CDR', label: 'TLC555 · SOIC-8',
    width: 12, pitch: 8, height: 1.75, length: 4.9, depth: 6 },
  { ...resistor, type: 'r680k', code: '680k', value: '680k', label: '680 kΩ · 0603' },
  { ...resistor, type: 'r1m', code: '1M', value: '1M', label: '1 MΩ · 0603' },
].map((lane, i) => ({ ...lane, slot: 16 + i, x: origin.x + (3 + i) * 15.6 }));

// Three reels supply the same package at different resistance values.
export function packageType(type) {
  return type === 'r680k' || type === 'r1m' ? 'resistor' : type;
}

// The SOIC and SOT-23 meshes lie lengthwise across the tape. KiCad's
// standard footprints put pin 1 at the upper left, a quarter turn away.
export function nozzleAngle(type, degrees) {
  if (type !== 'transistor' && type !== 'ic') return degrees;
  const angle = degrees - 90;
  return angle < -180 ? angle + 360 : angle > 180 ? angle - 360 : angle;
}

export const pulsePlacements = [];
export const pulsePockets = [];
const used = new Map();
function add(type, prefix, x, y, angle, number) {
  const { x: feedX, pitch } = lanes.find(lane => lane.type === type);
  const i = used.get(type) ?? 0;
  used.set(type, i + 1);
  pulsePlacements.push({ type, ref: prefix + (number ?? (i + 1)), ...point(x, y), angle: nozzleAngle(type, angle) });
  // The loaded pockets are offset towards the reel. Every pickup is at
  // the same window, slightly off-centre to allow for the sprocket holes.
  pulsePockets.push({ x: feedX + .5, y: pickY, offset: i * pitch });
}

// Place each timer with its bypass capacitor, then the FETs, timing
// and control capacitors, bridge and LED branches. Angles here are KiCad's.
for (const side of [-1, 1]) {
  add('ic', 'U', 6 * side, 0, side < 0 ? 180 : 0);
  add('capacitor', 'C', 11.7 * side, 2.855 * side, 90 * side);
}
for (const [i, x] of [-1, -1, 1, 1].entries()) {
  const side = i % 2 ? 1 : -1;
  add('transistor', 'Q', x * 34.5, -side * 17, x < 0 ? 0 : 180);
  if (i < 2) add('capacitor', 'C', 7.65 * side, 5.5 * side, side < 0 ? 180 : 0);
  else add('capacitor', 'C', 11.7 * side, -2.855 * side, -90 * side);
}
for (const y of [6, -6, 2, -2]) add('diode', 'D', -34.5, y, Math.abs(y) === 6 ? 180 : 0);
for (let i = 0; i < 12; i++) {
  const a = i * Math.PI / 6, x = Math.sin(a), y = Math.cos(a);
  const tangent = i < 6 ? 0 - 30 * i : 360 - 30 * i;
  add('led', 'LED', 26 * x, 26 * y, tangent);
  add('resistor', 'R', 19.5 * x, 19.5 * y, tangent);
}

// Keep Rev A's placement order and finish with the two timing resistors.
add('r680k', 'R', -5.875, -9.5, 180, 13);
add('r1m', 'R', 5.875, 9.5, 0, 14);
