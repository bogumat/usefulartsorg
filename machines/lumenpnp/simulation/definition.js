// @ts-check
import { LumenPnP } from './job.js';
import { start, maxX, maxY } from './layout.js';
import { interactions } from './interactions.js';

/** @satisfies {import('../../../engine/simulation/contracts.js').MachineDefinition<LumenPnP>} */
const spec = {
  asset: 'lumenpnp', base: 'LumenPnP', Model: LumenPnP, camera: [25, 34],
  shadows: true, interactions,
  axes: [
    { id: 'X', name: 'Head', initial: start.x, limits: [0, maxX], slide: { node: 'Head', axis: 'x', sign: 1 } },
    { id: 'Y', name: 'Gantry', initial: start.y, limits: [0, maxY], slide: { node: 'Gantry', axis: 'z', sign: -1 } },
  ],
  cameras: {
    margin: 1.12,
    views: {
      'Work view': { angles: [2, 48], target: [-44, 86, 29], frame: [390, 215] },
      Nozzles: { angles: [7, 26], node: 'Head', target: [0, 91, 65], frame: [94, 61], follow: true },
      PCB: { angles: [0, 66], node: 'Board', frame: [85, 54] },
      Strip: { angles: [9, 57], node: 'Feeder', frame: [50, 65] },
      Vision: { angles: [-16, 28], node: 'BottomCamera', offset: [0, 13, 0], frame: [85, 59] },
    },
  },
  capabilities: {
    workView: 'Work view', views: ['Nozzles', 'PCB', 'Strip', 'Vision', 'Top'],
    speeds: [1, 2, 5, 10, 20], speedField: 'timeScale', undo: true,
    resetHint: 'Stop, return held parts to the strip and reset the head. Keep placed resistors.',
    material: {
      hint: 'Fit a blank practice board and reload the strip.',
      reason: m => m.locked ? 'Stop the job first' : m.placed ? '' : 'The board is already empty',
      reset: m => m.resetMaterial(),
    },
  },
};
export default spec;
