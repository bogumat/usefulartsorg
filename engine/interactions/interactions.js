// Both the screen mask and ray picking use the nearest registered part.
// A wheel and clamp bolt, for instance, are nested inside a sliding body.
export function controlFor(object, targets) {
  for (let part = object; part; part = part.parent) {
    const action = targets.get(part);
    if (action) return action;
  }
}

// Holding a finger down is the touch equivalent of hovering.
export function shouldActivate(start, end, moved) {
  if (moved || end.type !== 'pointerup') return false;
  return start.pointerType !== 'touch' || end.timeStamp - start.timeStamp < 400;
}

// During a simulation pause every drag belongs to the camera. Only these
// clicks have a read-only meaning. Unknown or newly added controls stay inert.
export function pausedInspection(action, view) {
  switch (action.kind) {
    case 'part': case 'purge': return { piece: action.component };
    case 'workpiece': {
      if (action.laser.sheet !== action.component) return;
      const piece = action.laser.onBed;
      if (piece) return { piece };
      return;
    }
    case 'axis': case 'speed': return { view: 'Detail', focus: action.object };
    case 'camera': return { view: 'Camera' };
    case 'display': case 'lcd': return { view: view === 'Display' ? 'Fit' : 'Display' };
    case 'controller': case 'cncScreen': case 'encoder':
      return { view: view === 'Controller' ? 'Fit' : 'Controller' };
    case 'millRack': return { view: view === 'Tools' ? 'Fit' : 'Tools' };
    case 'travel': {
      const target = action.laser ? 'Head' : 'Print view';
      return { view: view === target ? 'Fit' : target };
    }
  }
}

export function actionHint({ kind, component, mode, laser, stud, machine }, view) {
  const { spec } = component;
  if (['indicator', 'arm', 'collar', 'probe'].includes(kind) && view !== 'Gauge') {
    return [spec.name, component.active ? 'Click to inspect · Drag to adjust' : 'Click to measure the bar'];
  }
  switch (kind) {
    case 'camera': return ['Chamber camera', 'Click to monitor the print'];
    case 'mains': return ['Rear power switch',component.powered ? 'Click to switch off' : 'Click to switch on'];
    case 'lamp': return ['Chamber light', component.powered ? 'Click to turn '+(component.lamp ? 'off' : 'on') : 'Power off'];
    case 'cover': return ['Magnetic front cover', component.coverOff ? 'Click to refit' :
      component.printing ? 'Click to pause and remove' : 'Click to remove · Drag to move head'];
    case 'sheet': return ['Textured PEI plate',component.sheetError || (component.sheetOff ? 'Click to refit' : 'Click to remove')];
    case 'display': return ['P1P display','Click to toggle close-up'];
    case 'lcd': return ['P1P display',view==='Display' ? 'Select a menu or control' : 'Click to inspect'];
    case 'printerKey': return [component.key==='Pad' ? 'Direction pad' : component.key, 'Press button'];
    case 'workpiece': {
      const number = laser.sheets.length>1 ? ' · '+(laser.sheets.indexOf(component)+1) : '';
      return [component.blank.name+number, laser.running ? 'Drag while cutting' :
        'Drag to move · Click to '+(laser.sheet===component?'inspect':'select')];
    }
    case 'block': return [component.blank.material+' blank', component.canPosition ?
      'Drag across the table' : 'Loosen the step clamps to move'];
    case 'laserControl': return [component.title,component.hint()];
    case 'travel':
      if (laser && spec.id==='X') return laser.focusLoose?['Module height','Drag up or down']:['Laser head','Drag in X and Y · Click for head view'];
      return [spec.id + ' · ' + spec.name, laser ? 'Drag to move · Click for head view' : 'Drag to move · Click to toggle print view'];
    case 'spool': return ['Slot ' + (component.index + 1) + ' · ' + component.label, 'Click to feed this filament'];
    case 'purge': return ['Purge curl ' + component.id, 'Drag to move · Scroll while holding to lift · Click to inspect'];
    case 'part': return [component.stock.spec.material + ' · ' + (component.stock.spec.label ?? 'Part') + ' ' + component.id, 'Drag to move · Click to inspect or delete'];
    case 'plate': return ['Spring steel plate',component.done ? 'Drag up to flex · Click to '+(component.sheetOff?'refit':'remove') : 'Drag the front edge up to release the print'];
    case 'indicator': return [spec.name, 'Drag across or up · Click to zero'];
    case 'collar': return ['Stand collar', 'Drag up or down along the post'];
    case 'arm': return ['Indicator arm', 'Drag to position · Click to lift or seat'];
    case 'probe': return ['Contact tip', 'Drag vertically · Click to lift or seat'];
    case 'bit': return [spec.name, component.slide.bit === spec ? 'Click to return to rack'
      : component.slide.tool?.bits ? 'Click to fit in drill chuck' : 'Click to fit chuck and drill'];
    case 'millRack': return ['End mills', 'Click to toggle close-up'];
    case 'millBit': return [spec.name, component.machine.tool === spec
      ? component.socket === false ? 'Click to remove cutter' : 'Click to return to block' : 'Click to fit in collet'];
    case 'cutter': return [spec.name, component.machine.tool === spec
      ? 'Click to restore turning tool' : 'Click to fit on cross slide'];
    case 'attachment': return [spec.name, component.slide.tool === spec
      ? 'Click to return to rack' : component.slide.tool ? 'Click to swap tailstock tools' : 'Click to fit to tailstock'];
    case 'controller': return ['CNC · Raspberry Pi 5', 'Click to toggle close-up'];
    case 'usbStick': case 'usbPort':
      return ['USB drive', component.locked ? 'Drive in use' : component.mounted ? 'Click to eject' : 'Click to insert'];
    case 'cncScreen':
      return ['CNC display', component.mounted ? 'Click to browse G-code' : 'Insert the USB drive'];
    case 'encoder': return [spec.id + ' · Jog dial', 'Drag to turn · Scroll to jog'];
    case 'axis': return [spec.id + ' · ' + spec.name, 'Drag to feed · Click to inspect'];
    case 'speed': return [spec.name + ' speed', 'Drag to set RPM · Click to inspect'];
    case 'power': {
      if (!spec.positions) return [spec.name, component.enabled ? 'Click to stop' : 'Click to start'];
      const position = spec.positions.find(p => p.mode === mode);
      const name = spec.name + ' · ' + position.label;
      if (mode === 'off') return [name, 'Click to stop'];
      return [name, 'Click for ' + component.belt[mode] + ' RPM'];
    }
    case 'grip': {
      if (stud) return ['Step clamp', machine.canPosition ? 'Drag along T-slot · Click to clamp' :
        component.moving ? 'Moving' : 'Click to release clamps'];
      return [spec.name, (component.target > 0 ? 'Click to clamp' : 'Click to release') + ' · Drag to adjust'];
    }
    case 'panel': return [spec.name, (component.target > .5 ? 'Click to close' : 'Click to open') + ' · Drag to adjust'];
    case 'slide': if (spec.angular) return [spec.name, component.released ? 'Drag to swivel' : 'Unbolt to change angle'];
      return [spec.name, component.released ? 'Drag along the bed' : 'Unbolt the base to slide'];
    case 'bolt': return [spec.name + ' clamp', component.released ? (spec.angular ? 'Click to tighten · Drag to swivel' : 'Click to tighten · Drag to slide') : 'Click to unbolt'];
  }
}
