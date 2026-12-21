import { cameras } from './cameras.js';
import { interactions } from '../interactions/controls.js';
import { travel } from '../../../engine/mechanics/mechanics.js';
import { Laser } from './mechanics.js';
import { panel } from './routes.js';

// D1 with the 40 W upgrade rail and controller. Bed coordinates run
// right and forward from the rear left of the usable optical envelope.
export default {
  cameras, interactions,
  capabilities: {
    sound: 'laser', workView: 'Work view', views: ['Head', 'Top'], fileFormats: ['SVG', 'DXF', 'G-code'],
    bench: true, undo: true, speeds: [1, 2, 5, 10, 25, 50, 100], speedField: 'timeScale',
    resetHint: 'Pause motion, fold the focus arm and keep the workpieces and marks.',
    material: {
      hint: 'Replace the selected sheet and keep other pieces.',
      reason: m => m.locked ? 'Stop the job before replacing stock' : '',
      reset: m => m.resetMaterial(),
    },
  },
  Model: Laser,
  asset: 'xtool-d1', base: 'D1', camera: [24, 38],
  laser: { watts: 40, spot: [.10,.15], bed: panel.top, centreZ: 19, rapid: 240, crossY: 21 },
  axes: [
    { id: 'X', name: 'Head', initial: 95, limits: [0,430], slide: travel('LaserX','x') },
    { id: 'Y', name: 'Gantry', initial: 73, limits: [0,348], slide: travel('LaserY','z') },
  ].map(axis => ({ pitch: 40, divisions: 4000, ...axis })),
};
