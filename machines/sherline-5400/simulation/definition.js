import { cameras } from './cameras.js';
import { interactions } from '../interactions/controls.js';
import { machining } from '../../../engine/simulation/capabilities.js';
import { leadscrew, spindle, travel, rotation } from '../../../engine/mechanics/mechanics.js';
import { milling } from '../../../engine/processes/milling/milling.js';
import { millSupports } from './supports.js';

// Control IDs belong to the machine. A position refers to the tool relative to
// the stock, so the physical table can travel in the opposite direction.
export default {
  cameras, interactions,
  capabilities: machining({
    sound: 'mill', fileFormats: ['G-code'], views: ['Tools', { name: 'Controller', when: m => m.cnc }],
    configuration: {
      label: 'CNC', title: 'Stop motion and fit or remove X, Y and Z stepper motors',
      active: m => m.cnc, toggle: m => { m.setCnc(!m.cnc); return 'Fit'; },
    },
  }),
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
  process: milling({ supports: millSupports, clearance: 93.48, table: 'Table', tableOrigin: [0,77.7,28.81] }),
};
