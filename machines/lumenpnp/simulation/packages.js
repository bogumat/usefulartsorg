// Body envelope in the model's local axes (X, Z, Y), then the carrier
// width and part pitch. All dimensions are mm. A package may occupy many
// slots with different values but never borrows another package's geometry.
function profile(label, length, depth, height, width = 8, pitch = 4, options = {}) {
  return { label, length, depth, height, width, pitch, ...options };
}

const paper = { paper: true };
const profiles = {
  resistor: profile('R 0603', 1.6, .8, .5, 8, 4, paper),
  r1206: profile('R 1206', 3.2, 1.6, .55, 8, 4, paper),
  c0603: profile('C 0603', 1.6, .8, .8, 8, 4, paper),
  capacitor: profile('C 0805', 2, 1.25, 1.25, 8, 4, paper),
  c1206: profile('C 1206', 3.2, 1.6, 1.6),
  // Panasonic FK size D loads with the negative stripe facing the holes.
  panasonicFK: profile('FK Ø6.3 × 5.8', 6.8, 6.6, 5.8, 16, 12, { large: true, reversed: true, pocketX: 1.25 }),
  bead0603: profile('Ferrite 0603', 1.6, .8, .8, 8, 4, paper),
  bead0805: profile('Ferrite 0805', 2, 1.25, .85, 8, 4, paper),
  led: profile('LED 0805', 2, 1.25, .7, 8, 4, paper),
  diode: profile('SOD-123', 3.7, 1.8, 1.25),
  sod123f: profile('SOD-123F', 3.5, 1.6, 1.1),
  sod323: profile('SOD-323', 2.5, 1.25, 1),
  transistor: profile('SOT-23', 2.9, 2.8, 1.1),
  ic: profile('SOIC-8', 4.9, 6, 1.75, 12, 8, { large: true }),
  vssop10: profile('VSSOP-10', 3, 4.9, 1.1, 12, 8, { large: true }),
  wqfn16: profile('WQFN-16 EP', 3, 3, .8, 12, 8, { large: true }),
};

export const packages = Object.fromEntries(Object.entries(profiles).map(([kind, p]) => [kind, p.label]));
export const profileFor = kind => Object.hasOwn(profiles, kind) ? profiles[kind] : undefined;

// The model's gull-wing leads run along X. In the default KiCad frame
// these packages have the row of leads containing pin 1 on the left.
export function nozzleAngle(type, degrees) {
  if (!['transistor', 'ic', 'vssop10'].includes(type)) return degrees;
  const angle = degrees - 90;
  return angle < -180 ? angle + 360 : angle > 180 ? angle - 360 : angle;
}
