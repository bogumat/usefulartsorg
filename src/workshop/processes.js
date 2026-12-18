import { Block, Bar } from './stock.js';
import { latheChips, millChips } from './chips.js';
import { latheSupports, millSupports } from './parts.js';
import { clampLimits, crossesClamp, MillSetup } from './mill-setup.js';

export const materials = {
  Brass: { color: 15973464, metalness: .69, roughness: .33 },
  Aluminium: { color: 14477041, metalness: .68, roughness: .35 },
  Copper: { color: 15046250, metalness: .63, roughness: .31 },
  Acetal: { color: 4739166, metalness: .1, roughness: .41 },
};

const flat = () => 0;
const round = (d, radius) => radius - Math.sqrt(Math.max(0, radius ** 2 - d ** 2));
const tool = (name, shape, radius, profile) => ({ name, shape, radius, profile });

// Every process maps machine coordinates to the local stock frame in mm.
// The mesh origin is the spindle nose on the mill and the cross slide on the lathe.

export const milling = ({ clearance, table, tableOrigin }) => ({
  orientation: {
    label: 'Face', action: 'Flip over', title: 'Turn the block upside down about X',
    guide: 'Flip over turns the block about X, swapping the front and back edges. A or B identifies the upper face. Cuts can break through into an opposite pocket.',
  },
  chips: millChips(tableOrigin),
  stockOrigin: ({ axes, stock }) => [tableOrigin[0]-axes.X.position+stock.setup.x, tableOrigin[1], tableOrigin[2]+axes.Y.position+stock.setup.z],
  supports: millSupports(tableOrigin, clearance),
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
  guide: 'Fit a cutter from Tools or Setup. Start the spindle, jog Z − once to plunge, then feed with X or Y. Raise Z to retract.',
});

// The lathe insert's leading edge is also its cut profile. Distance is
// axial from the tool centre, the return value is radial setback in mm.
const vTool = (name, width, included) =>
  tool(name, 'turn', width / 2, d => d / Math.tan(included * Math.PI / 360));

export const turning = ({ barOrigin, base, stockStart, chuckLimit }) => ({
  orientation: {
    label: 'End', action: 'Reverse', title: 'Reverse the bar end for end',
    guide: 'Reverse puts the free end in the chuck. After parting, it reverses the remaining stub. A or B identifies the exposed end.',
  },
  chips: latheChips(stockStart),
  stockOrigin: () => stockStart,
  supports: latheSupports(),
  cutAngles: [25, 51], drive: 'spindle', depth: 'X', stock: Bar,
  blank: { diameter: 22, length: 82, material: 'Brass' },
  dimensions: { diameter: [12, 30], length: [48, 112] },
  tools: [
    vTool('Turning tool', 6.2, 80),
    tool('2 mm groover', 'groove', 1, flat),
    tool('R2 round nose', 'round', 2, round),
    tool('1 mm parting blade', 'groove', .5, flat),
    vTool('60° V-tool', 5.2, 60),
    vTool('90° chamfer tool', 6.6, 90),
    tool('R3 bead tool', 'bead', 3, (d, r) => Math.sqrt(Math.max(0, r*r - d*d))),
  ],
  datum: b => ({ X: b.diameter / 2, Z: b.length - barOrigin, Q: 0 }),
  home: b => ({ X: b.diameter / 2 + .5, Z: Math.max(chuckLimit, b.length - barOrigin - 5), Q: 0 }),
  point: p => ({ x: barOrigin + p.Z, y: p.X, z: 0 }),
  focus: b => ({ node: base, offset: [stockStart[0] + b.length / 2, stockStart[1], stockStart[2]], span: b.length + 84 }),
  constrain(id, value, p, blank, cutter) {
    if (id === 'X') return { value: Math.max((cutter.shape === 'groove' ? 0 : .2) - (cutter.lead?.[1] ?? 0), value) };
    if (id === 'Z') return { value: Math.max(value, chuckLimit) };
    return { value };
  },
  sample(b, cutter) {
    const start = this.home(b);
    if (cutter.lead) {
      start.X -= cutter.lead[1];
      start.Z = Math.min(91, Math.max(chuckLimit, start.Z - cutter.lead[0]));
    }
    const plunge = { ...start, X: start.X - .5 - Math.min(2, b.diameter * .08) };
    const feed = { ...plunge, Z: Math.max(chuckLimit, b.length * .46 - barOrigin - (cutter.lead?.[0] ?? 0)) };
    const path = [[0, start], [.5, start], [1.2, plunge]];
    if (cutter.shape === 'groove' || cutter.shape === 'bead') {
      const next = { ...start, Z: Math.max(chuckLimit, start.Z - 7) };
      return [...path, [1.8, start], [2.4, next], [3.5, { ...next, X: plunge.X }], [4.2, next]];
    }
    return [...path, [3.7, feed], [4.3, { ...feed, X: start.X }]];
  },
  guide: 'Start the spindle, jog X − once, then feed with Z − towards the chuck. X is radial travel. Q extends the tailstock quill.',
});
