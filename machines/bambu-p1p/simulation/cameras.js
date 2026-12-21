// Hold the nozzle steady on screen while dragging the head by its cover or carriage.
const followHead = (m, held) => m.printing || !(held?.component === m.axes.X || held?.kind === 'cover');

export const cameras = {
  margin: 1.12,
  bounds(machine, rig, scene, include) {
    // Measure with the lid shut. Its travel extends only the top of the frame.
    if (machine.ams) rig.update(0);
    include(rig.base);
    if (machine.ams) rig.update();
  },
  views: {
    Machine: {
      adjust(m, frame) {
        const lift = m.ams ? 185 * m.lid.value : 0;
        frame.height += lift;
        frame.offsetY = lift / 2;
      },
    },
    'Print view': {
      angles: [9, 8], target: [0, 334, 15], frame: [204, 185],
      adjust(m, frame) {
        const gap = m.axes.Z.position;
        frame.height = Math.max(frame.height, gap + 145);
        frame.offsetY = -gap / 2;
      },
    },
    Toolhead: m => ({
      angles: [-5, m.sheetOff ? -4 : -Math.min(4, m.axes.Z.position / 5)],
      node: 'ServiceFocus', frame: [195, 122], follow: followHead,
    }),
    Nozzle: { angles: [-4, 15], node: 'Toolhead', offset: [0, -11, 0], frame: [58, 50], follow: followHead },
    Plate: m => ({
      angles: [4, m.axes.Z.position < 115 && !m.sheetOff ? 13 : 29],
      node: 'SteelSheet', offset: [0, 19, 0], frame: [355, 250], follow: true,
    }),
    Camera: { monitor: true },
    Display: { angles: [0, 25], node: 'Display', frame: [155, 75] },
    Rear: { angles: [166, 10], target: [0, 229, -190], frame: [470, 510] },
    Purges: { angles: [165, 39], target: [-64, 10, -301], frame: [145, 112] },
    Bench: { angles: [10, 23], node: 'P1P', target: [0, 118, 195], frame: [1220, 710] },
  },
};
