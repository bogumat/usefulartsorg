export function millSupports([x,y,z], clearance) {
  return [
    { boxes: [
      [0,-8,0,4000,16,4000], [0,22,0,94,44,304], [0,110,-109,50,132,75],
      [0,280,-76,47,208,43], [-151,13,166,130,26,42],
    ] },
    { at: m => [x-m.axes.X.position,y,z+m.axes.Y.position], boxes: [[0,-15,0,330,30,70]], table: true },
    { at: m => [x, y + m.axes.Z.position + clearance, z], boxes: [[0,51,0,28,40,28], [0,90,-15,73,46,85]] },
    { at: m => m.spec.cnc.controller.position, enabled: m => m.cnc,
      boxes: [[0,20,0,201,40,115], [0,55,-43,201,65,76]] },
  ];
}
