import { cutView, toolView } from '../../../engine/rendering/cutting-cameras.js';

const overview = m => m.cabinet ? 'Cabinet' : 'Machine';

export const cameras = {
  overview,
  prepare(machine, rig, name, paused) {
    if (name === 'Park') {
      if (!paused) machine.gauge.reset();
      name = overview(machine);
    }
    if (name === 'Gauge' && !paused) machine.gauge.deploy(machine.stock);
    // Inspecting the rack may show the cabinet without changing the user's setting.
    const enclosed = machine.cabinet || name === 'Tools';
    rig.showCabinet(enclosed, { rack: name === 'Tools', closeUp: name !== overview(machine) });
    return { name, enclosed };
  },
  bounds(machine, rig, scene, include) {
    if (!machine.cabinet) return include(rig.base);
    // Doors are widest when open but swing towards the camera halfway through.
    rig.update(1);
    include(scene);
    rig.update(.5);
    for (const panel of machine.spec.enclosure.panels) include(rig.node(panel.links[0].node));
    rig.update();
  },
  views: {
    Cabinet: m => ({ angles: m.spec.enclosure.camera }),
    'Cut view': cutView,
    Tools: toolView,
    Gauge: ({ spec: { gauge, base } }) => ({
      angles: gauge.camera, node: base, target: gauge.focus, frame: gauge.frame,
    }),
    Bench: { angles: [6, 62], node: 'Unimat', target: [0, 30, 55], frame: [746, 515] },
  },
};
