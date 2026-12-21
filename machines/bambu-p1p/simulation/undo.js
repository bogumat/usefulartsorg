// One local edit. The persistence snapshot intentionally omits uploaded
// paths, so keep the detached cursor and immutable paths in memory instead.
// Never clone a sliced file, physics world, or rigid body.
export function plateEdit(printer, removed = [], released = []) {
  const { started, run, layers, palette, lastFilament, lastIndex, partialIndex,
    origin, approach, prime, elapsed, fraction, purgeSlot, purgeAms, purgeFilament,
    hotend, heatbed, fan, strands, nozzleSize } = printer;
  const recovery = printer.recovery || (printer.done ? null : { hotend, heatbed, fan, restored:true });
  const job = started && { started, run, layers, palette, lastFilament, lastIndex, partialIndex,
    origin, approach, prime, elapsed, fraction, purgeSlot, purgeAms, purgeFilament, recovery };
  const height = run ? Math.max(run.height, fraction && printer.hasDeposit ? run.point(fraction).z : 0) :
    layers.length ? printer.axes.Z.position : 0;
  const bed = printer.axes.Z.position;
  const pieces = removed.map(({id,stock,position,rotation,velocity,spin}) =>
    ({ id, stock, position, rotation, velocity, spin }));
  // Flex creates fresh loose pieces. Reattaching the print consumes exactly
  // those pieces, and is unsafe if one has since been deleted.
  const ids = new Set(released.map(part => part.id));
  return {
    reason(p) {
      if (p.started) return 'Another print is on the plate';
      if (p.nozzleSize !== nozzleSize) return 'Refit the ' + nozzleSize + ' mm nozzle';
      if (!p.sheetOff && p.axes.Z.position + p.axes.Z.quantum / 2 < height)
        return 'Lower the bed to Z ≥ ' + Math.ceil(height) + ' mm';
      if (pieces.length && p.axes.Z.position !== bed) return 'Return the bed to Z = ' + bed + ' mm';
      let found = 0;
      for (const part of p.parts.items) {
        if (ids.has(part.id)) found++;
        else if ((!part.body && !p.parts.failed) || p.onPlate(part,256)) return 'Move other parts off the plate';
      }
      return found === ids.size ? '' : 'Released pieces are missing';
    },
    restore(p) {
      for (const part of p.parts.items.filter(part => ids.has(part.id))) p.parts.remove(part);
      for (const piece of pieces) p.parts.add(piece);
      p.strands = strands;
      if (job) {
        // A restored print stays paused. Reheat only on an explicit Resume.
        Object.assign(p,job);
        run?.select(p,run.tool);
      }
    },
  };
}

export function feedEdit(printer) {
  const { reel, strands } = printer;
  const travel = printer.reelTravel[reel];
  const count = strands.length;
  const tail = strands.at(-1);
  // Feeding can extend the strand still attached to the nozzle. No earlier
  // strand changes shape as a result of this operation.
  const hanging = tail && !tail.falling && !tail.resting;
  const previous = hanging && { ...structuredClone(tail), filament:tail.filament };
  return {
    reason: p => p.reelTravel[reel] !== travel ? '' : 'No filament moved',
    restore(p) {
      p.reelTravel[reel] = travel;
      p.strands.length = count;
      if (previous) p.strands[count - 1] = previous;
    },
  };
}

export function wasteEdit({ waste, strands }) {
  return {
    reason: p => p.waste.length || p.strands.length ? 'New material has been added' : '',
    restore(p) { p.waste = waste; p.strands = strands; },
  };
}
