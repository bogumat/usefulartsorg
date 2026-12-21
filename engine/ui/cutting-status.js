import { planGcode } from '../processes/gcode.js';

// Status, Job and Run all need the same preview. Plan once per machine pose,
// even for a large local file. Execution still validates the path afresh.
const previews = new WeakMap();
export function programPreview(model) {
  const { program, job, stock, tool, drive, axes, usb } = model;
  if (job) return { plan: job.plan };
  if (!usb.mounted || !model.secured || model.feeding || model.running) return {};
  if (program.error) return { error: program.error };
  const inputs = [program.source, stock, tool, model.setup?.revision, drive.target];
  for (const axis of Object.values(axes)) inputs.push(axis.ticks, axis.datum);
  const cached = previews.get(model);
  if (cached && inputs.every((value, i) => value === cached.inputs[i])) return cached.preview;
  let preview;
  try {
    preview = { plan: planGcode(program.source, model) };
  } catch (error) {
    preview = { error: error.message };
  }
  previews.set(model, { inputs, preview });
  return preview;
}

function motionBlock(model) {
  if (model.job) return 'Stop the program first';
  if (model.feeding || model.drive.enabled) return 'Stop motion first';
  if (model.running) return 'Wait for the spindle to stop';
}

export function usbBlock(model) {
  if (model.usb.reading) return 'Reading USB files…';
  if (model.usb.plug.moving) return model.usb.plug.target ? 'Inserting USB…' : 'Ejecting USB…';
  return motionBlock(model);
}

// A stop, hold or inspection is still available when starting a new pass
// would be blocked. Only the start buttons use these interlocks.
export function runBlock(model) {
  const busy = model.cnc ? usbBlock(model) : motionBlock(model);
  if (busy) return busy;
  if (model.cnc && !model.usb.mounted) return 'Insert the USB stick';
  if (!model.stock) return 'Load a blank';
  const slide = model.looseSlide;
  if (slide) return slide.released ? 'Tighten the ' + slide.spec.name.toLowerCase() : 'Tightening clamp…';
  if (model.fixture.moving) return 'Wait for the ' + model.fixture.spec.name.toLowerCase();
  if (!model.secured) return 'Close the ' + model.fixture.spec.name.toLowerCase();
  if (model.cnc) {
    const { error } = programPreview(model);
    if (error) return error;
  }
  if (!model.tool) return 'Fit a cutter from Tools';
  if (!model.cnc) return model.planSample().error;
}

export function machineStatus(model) {
  const { job, message, drive, program } = model;
  if (job) return { state: job.paused ? 'paused' : 'running', message: 'Line ' + job.current.line };
  if (model.sample) return { state: 'running', message: 'Sample pass' };
  if (model.feeding) {
    const rate = drive.enabled ? model.spec.cnc.feedRate : model.spec.cnc.jogRate;
    return { state: 'running', message: 'CNC feed · ' + rate + ' mm/min' };
  }
  if (model.running) {
    const hint = !drive.enabled ? 'Spindle coasting' : !model.tool ? 'Spindle on · No cutter'
      : !model.stock ? 'Spindle on · No blank' : 'Feed ' + model.process.depth + ' − to cut';
    return { state: 'running', message: message || hint };
  }

  // A USB action can follow a completed or failed run without clearing
  // its result. Surface the current USB state while the files are unavailable.
  if (model.cnc) {
    if (!model.usb.mounted || model.usb.reading) return { state: 'blocked', message: runBlock(model) };
    if (model.outcome?.code === 'fault') return { state: 'fault', message };
  }
  if (['separated', 'trimmed', 'program-complete', 'sample-complete'].includes(model.outcome?.code)) {
    return { state: 'complete', message };
  }
  const reason = runBlock(model);
  if (reason) {
    if (model.cnc && programPreview(model).error === reason) return { state: 'fault', message: reason };
    return { state: 'blocked', message: message || reason };
  }
  if (message) return { state: 'ready', message };
  if (model.cnc) {
    const hint = program.suggestedTool && program.suggestedTool !== model.tool.name
      ? 'Ø' + program.suggestedTool + ' suggested' : programPreview(model).plan.notes.join(' · ');
    if (hint) return { state: 'ready', message: hint };
  }
  return { state: 'ready', message: model.cnc ? 'G-code loaded' : 'Sample cut available' };
}
