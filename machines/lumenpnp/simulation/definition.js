// @ts-check
import { travel } from '../../../engine/mechanics/mechanics.js';
import { LumenPnP } from './job.js';
import { start, maxX, maxY } from './layout.js';
import { feederView, hasRail, prepareRail } from './feeder-views.js';
import { interactions } from './interactions.js';

/** @typedef {import('../../../engine/simulation/contracts.js').CameraView<LumenPnP>} Preset */
/** @satisfies {Record<string, Preset>} */
const fixtures = {
  'Practice PCB': { angles: [0, 66], node: 'Board', frame: [85, 54] },
  'Practice strip': { angles: [9, 57], node: 'Feeder', frame: [50, 65] },
  'Pulse PCB': { angles: [0, 73], node: 'PulseBoard', frame: [105, 84] },
};

/** @satisfies {import('../../../engine/simulation/contracts.js').MachineDefinition<LumenPnP>} */
const spec = {
  asset: 'lumenpnp', base: 'LumenPnP', Model: LumenPnP, camera: [25, 34],
  shadows: true, interactions,
  axes: [
    { id: 'X', name: 'Head', initial: start.x, limits: [0, maxX], slide: travel('Head', 'x') },
    { id: 'Y', name: 'Gantry', initial: start.y, limits: [0, maxY], slide: travel('Gantry', 'z', -1) },
  ],
  cameras: {
    margin: 1.12,
    prepare: prepareRail,
    views: {
      ...fixtures,
      'Work view': m => {
        if (m.boardId === 'practice') return { angles: [2, 48], target: [-6, 86, 19], frame: [456, 240] };
        if (hasRail(m.bank, true)) return { angles: [3, 58], target: [0, 85, 2], frame: [465, 500] };
        return { angles: [5, 51], target: [-6, 85, 128], frame: [465, 368] };
      },
      Nozzles: { angles: [7, 26], node: 'Head', target: [0, 91, 65], frame: [94, 61], follow: true },
      PCB: m => fixtures[m.boardId !== 'practice' ? 'Pulse PCB' : 'Practice PCB'],
      Strip: fixtures['Practice strip'],
      Feeders: m => feederView(m),
      'Pick window': m => {
        // During threading the parked head can obscure a rear feeder.
        // Once the nozzle approaches, view it from in front of the head.
        const t = m.teaching;
        const loadingRear = t?.lane.rear && (t.stage === 'advance' || t.stage === 'locate');
        return { angles: loadingRear ? [166, 56] : [-14, 41],
          node: 'PickWindow', target: [0, 4, 0], frame: [32, 23], follow: true };
      },
      Reels: m => feederView(m, true),
      Cameras: { angles: [-16, 28], node: 'BottomCamera', offset: [0, 13, 0], frame: [85, 59] },
      'Up camera': { monitor: true },
      'Down camera': { monitor: true },
    },
  },
  capabilities: {
    sound: 'pnp', fileFormats: ['CSV', 'ZIP'],
    workView: 'Work view', views: ['Nozzles', 'PCB',
      { name: 'Strip', when: m => m.boardId === 'practice' },
      { name: 'Feeders', when: m => m.boardId !== 'practice' },
      { name: 'Cameras', title: 'Inspect the down, up and side views' }, 'Top'],
    configuration: {
      label: 'PiP', title: 'Picture in picture · Show or hide both camera feeds',
      active: m => m.showFeeds,
      toggle(m) { m.showFeeds = !m.showFeeds; },
    },
    speeds: [1, 2, 5, 10, 20], speedField: 'timeScale', undo: true,
    resetHint: 'Stop, return held parts to the tapes and reset the head. Keep all boards.',
    material: {
      hint: 'Replace only the selected PCB and refill its feeders.',
      reason: m => m.manual ? 'Finish setup or inspection first' : m.locked ? 'Stop the job first'
        : m.placed ? '' : 'The board is already empty',
      reset: m => m.resetMaterial(),
    },
  },
};
export default spec;
