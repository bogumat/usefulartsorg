// @ts-check
import { LumenPnP } from './job.js';
import { start, maxX, maxY } from './layout.js';
import { interactions } from './interactions.js';

/** @typedef {import('../../../engine/simulation/contracts.js').CameraView<LumenPnP>} Preset */
/** @satisfies {Record<string, Preset>} */
const fixtures = {
  'Practice PCB': { angles: [0, 66], node: 'Board', frame: [85, 54] },
  'Practice strip': { angles: [9, 57], node: 'Feeder', frame: [50, 65] },
  'Pulse PCB': { angles: [0, 73], node: 'PulseBoard', frame: [105, 84] },
  Tapes: { angles: [4, 62], node: 'PulseFeeder', frame: [96, 82] },
};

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
      ...fixtures,
      'Work view': { angles: [2, 48], target: [-6, 86, 19], frame: [456, 240] },
      Nozzles: { angles: [7, 26], node: 'Head', target: [0, 91, 65], frame: [94, 61], follow: true },
      PCB: m => fixtures[m.boardId === 'pulse' ? 'Pulse PCB' : 'Practice PCB'],
      Strip: m => fixtures[m.boardId === 'pulse' ? 'Tapes' : 'Practice strip'],
      Vision: { angles: [-16, 28], node: 'BottomCamera', offset: [0, 13, 0], frame: [85, 59] },
      'Up camera': { monitor: true },
    },
  },
  capabilities: {
    workView: 'Work view', views: ['Nozzles', 'PCB', 'Strip', 'Vision', 'Up camera', 'Top'],
    speeds: [1, 2, 5, 10, 20], speedField: 'timeScale', undo: true,
    resetHint: 'Stop, return held parts to the strips and reset the head. Keep both boards.',
    material: {
      hint: 'Replace the selected PCB and refill its strips. Keep the other board.',
      reason: m => m.locked ? 'Stop the job first' : m.placed ? '' : 'The board is already empty',
      reset: m => m.resetMaterial(),
    },
  },
};
export default spec;
