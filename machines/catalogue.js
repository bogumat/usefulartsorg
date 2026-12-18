// The id is the basename of both the GLB and its transparent WebP poster.
// View angles are in degrees from the front (+Z), with +Y up.
export const machines = [
  {
    id: 'sherline-5400',
    kind: 'vertical milling machine',
    model: 'Sherline 5400',
    definition: 'a machine that shapes a workpiece by moving it past a rotating cutter held on a vertical spindle.',
    azimuth: 33,
    elevation: 16,
  },
  {
    id: 'unimat-3',
    kind: 'bench lathe',
    model: 'EMCO Unimat 3',
    definition: 'a small lathe that spins a workpiece against a cutting tool to make round parts such as shafts and bushes.',
    azimuth: -26,
    elevation: 22,
  },
  {
    id: 'bambu-p1p',
    kind: '3D printer',
    model: 'Bambu Lab P1P',
    definition: 'a CoreXY printer that builds objects by depositing successive layers of molten filament.',
    azimuth: 26,
    elevation: 14,
  },
  {
    id: 'xtool-d1',
    kind: 'diode laser engraver',
    model: 'xTool D1 · 40W',
    definition: 'a belt-driven gantry that moves a 40 W diode laser over a 430 × 348 mm working area to engrave or cut flat stock.',
    azimuth: 26,
    elevation: 36,
  },
];
