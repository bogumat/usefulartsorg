import { Block } from '../../materials/stock.js';
import { millChips } from '../../physics/chips.js';
import { flat, round, tool } from '../cutters.js';
import { clampLimits, crossesClamp, MillSetup } from './mill-setup.js';

// Every process maps machine coordinates to the local stock frame in mm.
// The mesh origin is the spindle nose on the mill and the cross slide on the lathe.

export const milling = ({ clearance, table, tableOrigin, supports }) => ({
  orientation: {
    label: 'Face', action: 'Flip over', title: 'Turn the block upside down about X',
    guide: 'Flip over turns the block about X, swapping the front and back edges. A or B identifies the upper face. Cuts can break through into an opposite pocket.',
  },
  chips: millChips(tableOrigin),
  stockOrigin: ({ axes, stock }) => [tableOrigin[0]-axes.X.position+stock.setup.x, tableOrigin[1], tableOrigin[2]+axes.Y.position+stock.setup.z],
  supports: supports(tableOrigin, clearance),
  cutAngles: [24, 32], drive: 'spindle', depth: 'Z', stock: Block,
  blank: { length: 84, width: 52, height: 14, material: 'Brass' },
  dimensions: { length: [55, 130], width: [46, 65], height: [8, 22] },
  tools: [
    tool('6 mm end mill', 'flat', 3, flat),
    tool('3 mm slot drill', 'flat', 1.5, flat),
    tool('6 mm ball nose', 'ball', 3, round),
    tool('90° V-bit', 'vee', 4, d => d),
    ...[1, 2, 4, 5, 8].map(d => tool(d + ' mm end mill', 'flat', d/2, flat)),
  ],
  datum: b => ({ X: 0, Y: 0, Z: b.height - clearance }),
  home: b => ({ X: 0, Y: 0, Z: b.height - clearance + .508 }),
  // The last reachable screw graduation represents the table plane. Without
  // this tolerance an 8 µm skin can hold an otherwise complete cutout.
  point: (p, increment = 0, setup) => ({ x: p.X - (setup?.x ?? 0),
    y: p.Z + clearance <= increment/2 + 1e-8 ? 0 : p.Z + clearance, z: -p.Y - (setup?.z ?? 0) }),
  focus: (b, setup) => ({ node: table, offset: [setup?.x ?? 0, b.height, setup?.z ?? 0], span: Math.max(158, b.length + 78) }),
  clampLimits(blank, cutter, setup = new MillSetup(blank), open) {
    return clampLimits(setup, blank.height, cutter, clearance, open);
  },
  constrain(id, value, p, blank, cutter, setup, open) {
    const proposed = { ...p, [id]: value };
    if (crossesClamp(p, proposed, this.clampLimits(blank, cutter, setup, open)) && !(id === 'Z' && value > p.Z)) {
      return { value: p[id], message: 'Step clamp in the way. Raise Z first.' };
    }
    return { value: id === 'Z' ? Math.max(value, -clearance) : value };
  },
  sample(b, cutter, setup) {
    const start = { ...this.home(b), X: setup.x - b.length * .24, Y: -setup.z };
    const plunge = { ...start, Z: this.datum(b).Z - (cutter.shape === 'vee' ? 2.18 : 2.54) };
    const feed = { ...plunge, X: setup.x + b.length * .24 };
    return [[0, start], [.5, start], [1.2, plunge], [3.7, feed], [4.3, { ...feed, Z: start.Z }]];
  },
  guide: 'Fit a cutter from the rack or the Tool section. Start the spindle, jog Z − once to plunge, then feed with X or Y. Raise Z to retract.',
});
