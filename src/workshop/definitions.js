import { leadscrew, spindle, twoSpeedSpindle, travel, rotation, hinge, leaf } from './mechanics.js';
import { panel } from './laser-routes.js';
import { milling, turning } from './processes.js';

// Control IDs belong to the machine. A position refers to the tool relative to
// the stock, so the physical table can travel in the opposite direction.
const sherline = {
  asset: 'sherline-5400',
  base: 'Base',
  hide: ['DrillChuck'],
  camera: [31, 19],
  // Sherline 8540, the motorised 12-inch 5400. Offsets from each wheel
  // pivot to the machined mounting face in the manual model, in mm.
  cnc: {
    stepsPerTurn: 200, jogRate: 360, feedRate: 120,
    controller: { position: [277, 0, 368], yaw: 15, overview: [31, 31] },
    axes: {
      X: { inset: 29.35, screw: 293.15, bearing: 'X_bearing', socket: 1, port: 61,
        // Service loop behind the moving table. Keep the long return leg outboard.
        route: ([x,,z], [u,,v], slack) => {
          const side = Math.max(x + 63, u + 48), back = z - 37 - slack;
          return [[x + 9,7,z - 9], [x + 22,4,back + 9], [side - 7,4,back],
            [side + 7,4,back + 39], [side - 4,5,(back + v) / 2 + 24], [u + 7,14,v - 46]];
        }, length: 560 },
      Y: { inset: 29.39, screw: 220.61, bearing: 'Y_bearing', socket: 1, port: -61,
        route: () => [[66,31,262], [92,10,276], [127,5,240], [156,14,219]] },
      Z: { inset: 27.81, screw: 206.69, bearing: 'Z_thrust_collar', socket: -1, smallWheel: true, port: 0,
        route: () => [[-59,448,-89], [-49,346,-135], [-45,175,-166], [-44,38,-187],
          [-24,6,-198], [46,4,-195], [88,4,-160], [104,4,-44], [133,4,81], [207,9,183]] },
    },
  },
  axes: [
    leadscrew('X', 'Table', [-109.855, 109.855], 1.27, travel('Table', 'x', -1), rotation('WheelX', 'x', -1)),
    leadscrew('Y', 'Saddle', [-63.5, 63.5], 1.27, travel('Saddle', 'z'), rotation('WheelY', 'z')),
    leadscrew('Z', 'Head', [-113.03, 45.72], 1.27, travel('Head', 'y'), rotation('WheelZ', 'y')),
  ],
  motors: [spindle({
    initial: 1000, range: [70, 2800], shaft: rotation('Spindle', 'y', -1),
    power: { node: 'Switch', axis: 'x', angle: m => m.enabled ? -.5 : .5 },
    dial: { node: 'Speed', axis: 'z', sweep: 4.76 },
  })],
  fixture: { name: 'Step clamps', type: 'clamps', node: 'Table', removable: true, duration: .5, initial: 0 },
  toolMount: 'Spindle',
  toolRack: { type: 'mill', node: 'Base', focus: [-151, 32, 166], camera: [12, 26], frame: [167, 101] },
  process: milling({ clearance: 93.48, table: 'Table', tableOrigin: [0,77.7,28.81] }),
};

const foldingDoor = (side, sign) => hinge(side, side + ' door', [
  leaf(side + 'Side', 'y', sign * 49, .12, 1),
  leaf(side + 'Door', 'y', sign * 103, 0, .84),
], [sign, 0]);

// The retracted nose sits 186.3 mm from the chuck face. The bed clamp
// clears the carriage at 75 + Z, the nose clears the tool post at 57.5 + Z.
// These clearances come from the reconstructed model, in millimetres.
const chuckLimit = -22;
const carriageClearance = 75, toolClearance = 57.5;
// The tool post must clear the broad shoulder, but the slender point or
// drill can project past it on the spindle centreline.
const shoulder = slide => toolClearance + (slide.tool?.shoulder ?? 0);
const noseLimit = (Z, blank, slide, depth = 0) =>
  Math.max(shoulder(slide) + Z, (blank?.length ?? 0) + slide.reach - depth);
const tailstockMinimum = ({ Z, Q }, blank, slide) =>
  Math.max(carriageClearance + Z, Q + noseLimit(Z, blank, slide));
// A graduated set of short twist drills. Keep a common point angle so
// nested pilot and finish holes have an exact piecewise-linear envelope.
const bits = [1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((diameter, i) => ({
  id: 'drill-' + diameter, name: 'Ø' + diameter + ' mm twist drill',
  diameter, radius: diameter / 2, point: diameter * .3,
  length: 14 + 2 * i, depth: 10 + 2 * i,
  rack: [-41 + 5.8 * i, 179, -135.9],
}));
const tailstock = {
  id: 'tailstock', name: 'Tailstock', travel: travel('Tailstock', 'x'),
  initial: 186.3, limits: [0, 191.3],
  socket: {
    node: 'Quill', origin: [-2.7, 0, 0], feed: 'Q', rack: 'ToolBoard',
    tools: [
      { id: 'centre', name: 'Live centre', rack: [-216, 298, -127], length: 46, shoulder: 31, taper: 6 / 15,
        radius: 11.3, parts: ['ToolBoard_Steel', 'ToolBoard_Chrome'], rotating: 'ToolBoard_Chrome' },
      { id: 'chuck', name: 'Drill chuck', rack: [-216, 231, -127], length: 42, shoulder: 42,
        radius: 15.2, parts: ['ToolBoard_Steel', 'ToolBoard_Hub'],
        bits, bit: bits.find(bit => bit.diameter === 3) },
    ],
  },
  bolt: { node: 'TailClamp', lift: 2.4, turns: 1.75, duration: .32 },
  minimum: tailstockMinimum,
  blankMinimum: (blank, slide) => tailstockMinimum({ Z: chuckLimit, Q: 0 }, blank, slide),
  axisMax: {
    Z: (s, { Q }, blank, slide) => s - Math.max(carriageClearance, shoulder(slide) + Q),
    Q: (s, { Z }, blank, slide, depth) => s - noseLimit(Z, blank, slide, depth),
  },
};

const stockStart = [-81, 87, 30];
const unimat = {
  asset: 'unimat-3-cabinet',
  base: 'Unimat',
  shadows: true,
  camera: [21, 26],
  slides: [tailstock, {
    id: 'post', name: 'Tool post', angular: true, initial: 0, limits: [-30, 30],
    pivot: [-7, 0, 31], bolt: { duration: .25, turns: 1.5, lift: 1.9 },
  }],
  gauge: {
    name: 'Dial indicator', node: 'StandIndicator',
    // Gauge pose and dimensions relative to Unimat, in mm.
    origin: stockStart, parked: [8, 202, -17], post: [66, 114, -79],
    collarLimits: [91, 186], links: [105, 96], back: 22,
    tip: 2.1, reach: 66.1, travel: 10, division: .01, perTurn: 1,
    jawClearance: 15, span: 82, lift: 26, preload: 5,
    camera: [6, 8], focus: [-9, 152, 10], frame: [234, 194],
  },
  axes: [
    leadscrew('X', 'Cross slide', [-26, 26], 1, travel('CrossSlide', 'z'), rotation('CrossWheel', 'z')),
    leadscrew('Z', 'Carriage', [-26, 91], 1, travel('Carriage', 'x'), rotation('LeadWheel', 'x')),
    leadscrew('Q', 'Quill', [0, 23], 1, travel('Quill', 'x', -1), rotation('TailWheel', 'x', -1)),
  ],
  motors: [twoSpeedSpindle({
    initial: 920,
    belts: [
      { name: 'BC·1', slow: 130, fast: 200 },
      { name: 'BC·2', slow: 350, fast: 560 },
      { name: 'AC·1', slow: 920, fast: 1500 },
      { name: 'AC·2', slow: 2450, fast: 4000 },
    ],
    shaft: rotation('Chuck', 'x', -1),
    power: {
      node: 'Rocker', axis: 'x',
      // The fixed legend beside the rocker marks −Z as I, +Z as II.
      angle: m => m.mode === 'slow' ? -.25 : m.mode === 'fast' ? .25 : 0,
      contact: ({ z }) => z < -.003 ? 'slow' : z > .003 ? 'fast' : 'off',
    },
  })],
  fixture: {
    name: 'Chuck jaws', type: 'jaws', node: 'Chuck', duration: .5, initial: 0,
    jaws: ['Jaw0', 'Jaw1', 'Jaw2'], maxRadius: 18.5, stockOffset: 31, gripDepth: 11.7,
  },
  toolMount: 'CrossSlide',
  toolRack: {
    node: 'ToolBoard', focus: [-18, 275, -134], camera: [-20, 6], pitch: 10,
    first: [-40, 378.5, -130.7], mount: [-13, 31, 0],
  },
  process: turning({ barOrigin: 46, base: 'Unimat', stockStart, chuckLimit }),
  enclosure: {
    root: 'Stand',
    camera: [-12, 34],
    panels: [foldingDoor('Left', -1), foldingDoor('Right', 1), hinge('Lid', 'Lid', [leaf('Lid', 'x', -109)])],
  },
};

// The P1P moves its head in X, the entire gantry in Y and the bed down
// in Z. All three coordinates measure from the front left of the plate.
const p1p = {
  asset: 'bambu-p1p', base: 'P1P', camera: [24, 10], shadows: true,
  external: { name: 'Ivory', colour: '#eee3d2' },
  axes: [
    { id: 'X', name: 'Head', initial: 128, slide: travel('Toolhead','x') },
    { id: 'Y', name: 'Gantry', initial: 73, slide: travel('Gantry','z',-1) },
    // Preserve sub-layer motion during continuous spiral printing.
    { id: 'Z', name: 'Bed', initial: 191, slide: travel('Bed','y',-1), divisions: 1000 },
  ].map(axis => ({ limits: [0,256], pitch: 1, divisions: 100, ...axis })),
  ams: {
    node: 'AMS',
    lid: { ...hinge('lid', 'AMS lid', [leaf('AMSLid','x',-85)]), initial: 0 },
    slots: [
      { name: 'Ivory', colour: '#eee3d2' }, { name: 'Green', colour: '#07a451' },
      { name: 'Blue', colour: '#134acf' }, { name: 'Orange', colour: '#f3370d' },
    ],
  },
};

// D1 with the 40 W upgrade rail and controller. Bed coordinates run
// right and forward from the rear left of the usable optical envelope.
const d1 = {
  asset: 'xtool-d1', base: 'D1', camera: [24, 38],
  laser: { watts: 40, spot: [.10,.15], bed: panel.top, centreZ: 19, rapid: 240, crossY: 21 },
  axes: [
    { id: 'X', name: 'Head', initial: 95, limits: [0,430], slide: travel('LaserX','x') },
    { id: 'Y', name: 'Gantry', initial: 73, limits: [0,348], slide: travel('LaserY','z') },
  ].map(axis => ({ pitch: 40, divisions: 4000, ...axis })),
};

export const definitions = { 'xtool-d1': d1, 'sherline-5400': sherline, 'unimat-3': unimat, 'bambu-p1p': p1p };
