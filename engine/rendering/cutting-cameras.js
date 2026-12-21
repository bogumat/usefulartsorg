// Common defaults for machines using a cutting process and a tool rack.
export function cutView(machine) {
  const { process } = machine.spec;
  const { node, offset, span } = process.focus(machine.workpiece ?? machine.blank, machine.setup);
  return { angles: process.cutAngles, node, target: offset, frame: [span, 128], keepManual: true };
}

export function toolView(machine) {
  const { camera, node, focus, frame } = machine.spec.toolRack;
  return { angles: camera, node, target: focus, frame: frame ?? [108, 234] };
}
