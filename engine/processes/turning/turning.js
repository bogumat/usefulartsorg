import { Bar } from '../../materials/stock.js';
import { latheChips } from '../../physics/chips.js';
import { flat, round, tool } from '../cutters.js';

// The lathe insert's leading edge is also its cut profile. Distance is
// axial from the tool centre, the return value is radial setback in mm.
const vTool = (name, width, included) =>
  tool(name, 'turn', width / 2, d => d / Math.tan(included * Math.PI / 360));

export const turning = ({ barOrigin, base, stockStart, chuckLimit, supports }) => ({
  orientation: {
    label: 'End', action: 'Reverse', title: 'Reverse the bar end for end',
    guide: 'Reverse puts the free end in the chuck. After parting, it reverses the remaining stub. A or B identifies the exposed end.',
  },
  chips: latheChips(stockStart),
  stockOrigin: () => stockStart,
  supports: supports(),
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
