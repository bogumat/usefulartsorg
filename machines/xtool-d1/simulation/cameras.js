export const cameras = {
  margin: 1.12,
  views: {
    'Work view'(machine) {
      const [x, z] = machine.sheets.length === 1 ? machine.sheet.position : [0, 0];
      return {
        angles: [0, 67], target: [x, machine.surface, machine.spec.laser.centreZ + z],
        keepManual: true, frame: [540, 550],
        adjust(m, frame) {
          if (m.sheets.length > 1) return;
          frame.width = m.blank.length + 40;
          frame.height = m.blank.width + 50;
        },
      };
    },
    Head: { angles: [32, 19], node: 'Diode40W', offset: [0, 60, 0], frame: [230, 238], follow: true },
    Bench: { angles: [6, 62], target: [0, 42, 140], frame: [940, 925] },
  },
};
