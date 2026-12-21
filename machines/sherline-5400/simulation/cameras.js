import { cutView, toolView } from '../../../engine/rendering/cutting-cameras.js';

export const cameras = {
  views: {
    Machine: m => ({ angles: m.cnc ? m.spec.cnc.controller.overview : m.spec.camera }),
    'Cut view'(m) {
      const view = cutView(m);
      if (m.cnc) {
        view.angles = [4, 52];
        view.follow = true;
        view.frame = [m.blank.length + 42, m.blank.width + 40];
      }
      if (m.setup && m.fixture.target > 0) {
        view.target = [0, m.blank.height, 0];
        view.frame = [350, 190];
      }
      return view;
    },
    Tools: toolView,
    Controller: m => ({
      angles: [m.spec.cnc.controller.yaw + 11, 38],
      node: 'Controller face', target: [19, 1, 0], frame: [290, 213],
    }),
    Bench: { angles: [6, 62], node: 'Base', target: [55, 30, 120], frame: [935, 730] },
  },
};
