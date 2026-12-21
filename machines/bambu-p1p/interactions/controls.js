import { loosePart, toggleView, travelDrag } from '../../../engine/interactions/interactions.js';
import { mm } from '../../../engine/mechanics/mechanics.js';

const display = {
  hint: () => ['P1P display', 'Click to toggle close-up'],
  cursor: (_, current) => current === 'Display' ? 'zoom-out' : 'pointer',
  quiet: (_, current) => current === 'Display',
  paused: (_, current) => ({ view: toggleView('Display', current) }),
  activate: (_, { view, current }) => view(toggleView('Display', current)),
};

function moveHead({ machine }, { planeDrag }) {
  if (machine.motionLocked) return;
  const { X, Y } = machine.axes;
  return planeDrag([X.position, -Y.position], (x, z) => {
    machine.move('X', x);
    machine.move('Y', -z);
  });
}
function toggleSheet({ machine, kind }, { view, current }) {
  if (!machine.sheetError) {
    machine.toggleSheet();
    if (current !== 'Plate') view('Plate');
  } else if (kind === 'plate') view('Print view');
}

export const interactions = {
  travel: {
    pick: (action, hit, { paused }) => paused || !(action.machine.motionLocked || action.machine.printing) ? action : undefined,
    hint: ({ component: { spec } }) => [spec.id + ' · ' + spec.name, 'Drag to move · Click to toggle print view'],
    cursor: ({ component }) => component.spec.id === 'Z' ? 'ns-resize' : 'move',
    paused: (_, current) => ({ view: toggleView('Print view', current) }),
    activate: (_, { view, current }) => view(toggleView('Print view', current)),
    drag: (action, context) => action.component === action.machine.axes.X ? moveHead(action, context) : travelDrag(action, context),
  },
  cover: {
    hint: ({ machine }) => ['Magnetic front cover', machine.coverOff ? 'Click to refit'
      : machine.printing ? 'Click to pause and remove' : 'Click to remove · Drag to move head'],
    activate({ machine }, { view, current }) {
      machine.toggleCover();
      if (current !== 'Toolhead') view('Toolhead');
    },
    drag: moveHead,
  },
  sheet: {
    pick(action, hit, { rig }) {
      if (action.machine.sheetOff || action.object.name !== 'Coating') return action;
      return action.machine.motionLocked ? undefined : rig.targets.get(rig.node('Bed'));
    },
    hint: ({ machine }) => ['Textured PEI plate', machine.sheetError || (machine.sheetOff ? 'Click to refit' : 'Click to remove')],
    cursor: ({ machine }) => machine.sheetError ? 'not-allowed' : 'pointer',
    activate: toggleSheet,
  },
  plate: {
    // Ignore the extra front-edge handle when the plate cannot be flexed.
    pick: action => action.machine.canFlex ? action : null,
    hint: ({ machine }) => ['Spring steel plate', machine.done ? 'Drag up to flex · Click to ' + (machine.sheetOff ? 'refit' : 'remove')
      : 'Drag the front edge up to release the print'],
    cursor: () => 'ns-resize',
    activate: toggleSheet,
    drag: ({ machine }, { mmPerPixel }) => (_, dy) => machine.liftPlate(dy * mmPerPixel),
    finish: ({ machine }) => machine.releasePlate(),
  },
  spool: {
    hint: ({ machine, component }) => ['Slot ' + (component.index + 1) + ' · ' + component.label,
      machine.slotReason || 'Click to select this filament'],
    cursor: ({ machine }) => machine.slotReason ? 'not-allowed' : 'pointer',
    activate({ machine, component }) { machine.slot = component.index; },
  },
  camera: {
    hint: () => ['Chamber camera', 'Click to monitor the print'],
    paused: () => ({ view: 'Camera' }),
    activate: (_, { view }) => view('Camera'),
  },
  mains: {
    hint: ({ machine }) => ['Rear power switch', machine.powered ? 'Click to switch off' : 'Click to switch on'],
    activate: ({ machine }) => machine.switchPower(),
  },
  lamp: {
    hint: ({ machine }) => ['Chamber light', machine.powered ? 'Click to turn ' + (machine.lamp ? 'off' : 'on') : 'Power off'],
    activate({ machine }) { if (machine.powered) machine.lamp = !machine.lamp; },
  },
  purge: {
    ...loosePart,
    hint: ({ component }) => ['Purge curl ' + component.id, 'Drag to move · Scroll while holding to lift · Click to inspect'],
  },
  display,
  lcd: {
    ...display,
    pick: (action, hit) => ({ ...action, x: 192 * hit.uv.x, y: 64 * (1 - hit.uv.y) }),
    cursor: () => 'pointer',
    hint: (_, current) => ['P1P display', current === 'Display' ? 'Select a menu or control' : 'Click to inspect'],
    activate({ machine, x, y }, { view, current }) {
      if (current === 'Display') machine.panel.tap(x, y);
      else view('Display');
    },
    wheel({ machine }, event, current) {
      if (current !== 'Display') return false;
      machine.panel.press(event.deltaY < 0 ? 'Up' : 'Down');
      return true;
    },
  },
  printerKey: {
    quiet: display.quiet,
    pick(action, hit, { rig }) {
      let { key } = action.component;
      if (key === 'Pad') {
        const pt = rig.node('Display').worldToLocal(hit.point);
        const dx = pt.x / mm - 36.4, dy = pt.y / mm;
        key = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'Right' : 'Left' : dy > 0 ? 'Up' : 'Down';
      }
      return { ...action, key };
    },
    hint: ({ component }) => [component.key === 'Pad' ? 'Direction pad' : component.key, 'Press button'],
    activate({ machine, key }, { view, current }) {
      if (current !== 'Display') view('Display');
      machine.panel.press(key);
    },
  },
};
