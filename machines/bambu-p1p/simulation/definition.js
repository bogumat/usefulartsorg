import { cameras } from './cameras.js';
import { interactions } from '../interactions/controls.js';
import { timeScales } from '../../../engine/processes/printing/print-profile.js';
import { travel, hinge, leaf } from '../../../engine/mechanics/mechanics.js';
import { Printer } from './mechanics.js';

// The P1P moves its head in X, the entire gantry in Y and the bed down
// in Z. All three coordinates measure from the front left of the plate.
export default {
  cameras, interactions,
  capabilities: {
    sound: 'printer', workView: 'Print view', views: ['Toolhead', 'Nozzle', 'Plate', 'Camera', 'Display', 'Rear'],
    bench: true, undo: true, speeds: timeScales, speedField: 'timeScale',
    fileFormats: ['G-code', '3MF'], extruder: true, keypad: true,
    configuration: {
      label: 'AMS', title: 'Fit or remove the four-spool feeder',
      active: m => m.ams,
      toggle(m, view) { m.setAms(!m.ams); return ['Rear', 'Display'].includes(view) ? view : 'Fit'; },
    },
    resetHint: 'Park the axes, return to the home screen and keep the print.',
    resetReason: m => !m.powered ? 'Switch on the printer first' : m.coverOff ? 'Refit the front cover' :
      m.sheetMoving ? 'Wait for the sheet to settle' : '',
    material: {
      hint: 'Clear the build plate, including partial prints. Keep bench parts and filament settings.',
      reason: m => m.printing ? 'Pause the print first' : m.feeding ? 'Wait for extrusion to finish' :
        m.sheetMoving ? 'Wait for the sheet to settle' : !m.canClearPlate ? 'The plate is clear' : '',
      reset: m => m.clear(),
    },
  },
  Model: Printer,
  asset: 'bambu-p1p', base: 'P1P', camera: [24, 10], shadows: true,
  external: { name: 'Ivory', colour: '#eee3d2' },
  axes: [
    { id: 'X', name: 'Head', initial: 128, slide: travel('Toolhead','x') },
    { id: 'Y', name: 'Gantry', initial: 73, slide: travel('Gantry','z',-1) },
    // Preserve sub-layer motion during continuous spiral printing.
    { id: 'Z', name: 'Bed', initial: 191, slide: travel('Bed','y',-1), divisions: 1000 },
  ].map(axis => ({ limits: [0,256], pitch: 1, divisions: 100, ...axis })),
  ams: {
    node: 'AMS',
    lid: { ...hinge('lid', 'AMS lid', [leaf('AMSLid','x',-85)]), initial: 0 },
    slots: [
      { name: 'Ivory', colour: '#eee3d2' }, { name: 'Green', colour: '#07a451' },
      { name: 'Blue', colour: '#134acf' }, { name: 'Orange', colour: '#f3370d' },
    ],
  },
};
