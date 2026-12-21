import { cameras } from './cameras.js';
import { interactions } from '../interactions/controls.js';
import { machining } from '../../../engine/simulation/capabilities.js';
import { leadscrew, twoSpeedSpindle, travel, rotation, hinge, leaf } from '../../../engine/mechanics/mechanics.js';
import { turning } from '../../../engine/processes/turning/turning.js';
import { latheSupports } from './supports.js';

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
export default {
  cameras, interactions,
  capabilities: machining({
    sound: 'lathe', views: ['Tools', { name: 'Gauge', exit: 'Park', movesHardware: true }],
    configuration: {
      label: 'Cabinet', title: 'Show or hide the enclosure',
      active: m => m.cabinet, toggle: m => { m.cabinet = !m.cabinet; return 'Fit'; },
    },
  }),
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
  process: turning({ supports: latheSupports, barOrigin: 46, base: 'Unimat', stockStart, chuckLimit }),
  enclosure: {
    root: 'Stand',
    camera: [-12, 34],
    panels: [foldingDoor('Left', -1), foldingDoor('Right', 1), hinge('Lid', 'Lid', [leaf('Lid', 'x', -109)])],
  },
};
