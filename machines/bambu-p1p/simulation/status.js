// The sidebar button and status line mirror the printer's interlocks.
export function printBlocker(model) {
  if (model.hardwareError) return model.hardwareError;
  if (model.reading) return 'Reading toolpaths';
  if (model.calibration) return 'Finish calibration first';
  if (model.feeding) return 'Finish feeding first';
  if (model.holdingPlate || model.liftingPlate || model.plateLift) return 'Release the plate';
  if (!model.plan && !model.started) return 'Choose a sliced file';
  if (model.needsAms) return 'Connect AMS';
  if (model.occupied) return model.canClearPlate ? 'Move or clear parts' : 'Move print off plate';
  if (!model.loaded) return 'Load filament in Feeding';
  return '';
}

export function machineStatus(model) {
  if (!model.powered) return { state: 'off', message: 'Switch on at rear' };
  if (model.parts.failed) return { state: 'fault', message: 'Part physics unavailable' };
  if (model.sheetMoving || model.coverMoving) return { state: 'running', message: model.hardwareError };
  if (model.liftingPlate || model.plateLift) return { state: 'running', message: 'Flexing plate' };
  if (model.travel.size && !model.feeding) return { state: 'running', message: 'Positioning' };
  if (model.done && model.canFlex && !model.coverOff) return { state: 'complete', message: 'Lift front edge to release' };
  if (model.hardwareError) return { state: 'blocked', message: model.hardwareError };
  if (model.printing || model.feeding || model.calibration) return { state: 'running', message: model.status };
  if (model.reading) return { state: 'running', message: 'Reading toolpaths' };
  const blocker = printBlocker(model);
  if (blocker) return { state: 'blocked', message: blocker };
  if (model.started) return { state: 'paused', message: model.recovery && !model.recovery.restored ? 'Resume after power loss' : 'Print paused' };
  return { state: 'ready', message: 'Ready to print' };
}
