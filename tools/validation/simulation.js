import { Machine } from '../../engine/mechanics/machine.js';
import { checkCapabilities } from '../../engine/simulation/capabilities.js';

const named = value => typeof value === 'string' && !!value.trim();
const pair = value => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);

export function checkDefinition(id, spec) {
  if (!named(spec?.asset)) throw Error(id + ': missing workshop asset');
  if (!named(spec.base)) throw Error(id + ': missing base node');
  if (!pair(spec.camera)) throw Error(id + ': camera needs [azimuth, elevation] in degrees');
  if (!Array.isArray(spec.axes)) throw Error(id + ': axes must be an array');
  const ids = new Set();
  for (const axis of spec.axes) {
    if (!named(axis?.id) || !named(axis.name) || ids.has(axis.id)) {
      throw Error(id + ': axes need unique IDs and names, check ' + axis?.id);
    }
    ids.add(axis.id);
    const { limits, initial } = axis;
    if (!pair(limits) || limits[0] >= limits[1] ||
        (initial !== undefined && (!Number.isFinite(initial) || initial < limits[0] || initial > limits[1]))) {
      throw Error(id + ': invalid limits or initial position for axis ' + axis.id);
    }
    for (const key of ['slide', 'wheel']) {
      const link = axis[key];
      if (link === undefined && !spec.process) continue;
      if (!named(link?.node) || !['x', 'y', 'z'].includes(link.axis) || ![-1, 1].includes(link.sign)) {
        throw Error(id + ': invalid ' + key + ' for axis ' + axis.id);
      }
    }
  }
  if ((spec.Model === undefined) === (spec.process === undefined) ||
      (spec.Model !== undefined && typeof spec.Model !== 'function') ||
      (spec.process !== undefined && (!spec.process || typeof spec.process !== 'object'))) {
    throw Error(id + ': provide either a Model constructor or a cutting process');
  }
  if (!spec.capabilities) throw Error(id + ': declare capabilities (use {} for no optional features)');
  checkCapabilities(spec);
}

// Check the same model instance a fresh session would receive. A constructor
// can expose methods and state on the instance instead of its prototype.
export function checkInstance(id, spec) {
  let model;
  try {
    model = new (spec.Model ?? Machine)(spec);
  } catch (cause) {
    throw Error(id + ': could not create simulation: ' + cause.message, { cause });
  }
  const { undo, keypad, extruder, speeds, speedField } = spec.capabilities;
  if (model.spec !== spec || typeof model.busy !== 'boolean') {
    throw Error(id + ': model must expose its spec and boolean busy state');
  }
  const methods = ['advance', 'stop', 'reset'];
  if (spec.Model) methods.push('snapshot', 'restore');
  if (extruder) methods.push('jogExtruder');
  if (undo) methods.push('undo');
  for (const key of methods) {
    if (typeof model[key] !== 'function') throw Error(id + ': model needs ' + key + '()');
  }
  if (undo && typeof model.canUndo !== 'boolean') throw Error(id + ': undo requires boolean canUndo');
  if (keypad && typeof model.panel?.press !== 'function') throw Error(id + ': keypad requires panel.press()');
  if (speeds && !speeds.includes(model[speedField])) {
    throw Error(id + ': ' + speedField + ' must start at a supported speed');
  }
  return model;
}

const states = new Set(['loading', 'off', 'ready', 'running', 'paused', 'complete', 'blocked', 'fault']);

export function checkUI(id, ui, model) {
  const required = ['bind', 'Controls', 'Guide', 'Run', 'machineStatus'];
  if (ui.Hardware !== undefined) required.push('Hardware');
  for (const key of required) {
    if (typeof ui[key] !== 'function') throw Error(id + ': ui/controls.jsx needs a named ' + key + ' function');
  }
  const status = ui.machineStatus(model);
  if (!states.has(status?.state) || typeof status.message !== 'string') {
    throw Error(id + ': machineStatus() must return a valid state and message');
  }
}
