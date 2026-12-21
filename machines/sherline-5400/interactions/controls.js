import { grip, toggleView } from '../../../engine/interactions/interactions.js';
import { tau } from '../../../engine/mechanics/mechanics.js';

const drive = {
  hint: ({ component: usb }) => ['USB drive', usb.locked ? 'Drive in use' : usb.mounted ? 'Click to eject' : 'Click to insert'],
  cursor: ({ component }) => component.locked ? 'not-allowed' : 'pointer',
  activate: ({ component }) => component.toggle(),
};

const controller = {
  hint: () => ['CNC · Raspberry Pi 5', 'Click to toggle close-up'],
  orbit: true,
  outline: () => 'hidden',
  quiet: (_, current) => current === 'Controller',
  cursor: (_, current) => current === 'Controller' ? 'zoom-out' : 'pointer',
  paused: (_, current) => ({ view: toggleView('Controller', current) }),
  activate: (_, { current, view }) => view(toggleView('Controller', current)),
};

export const interactions = {
  controller,
  usbStick: drive,
  usbPort: { ...drive, outline: controller.outline },
  cncScreen: {
    quiet: controller.quiet,
    outline: controller.outline,
    paused: controller.paused,
    hint: ({ component }) => ['CNC display', component.mounted ? 'Click to browse G-code' : 'Insert the USB drive'],
    cursor: ({ component }, current) => !component.locked ? 'pointer' : current === 'Controller' ? 'default' : 'not-allowed',
    pick: (action, hit) => ({ ...action, x: 204 * hit.uv.x, y: 108 * (1 - hit.uv.y) }),
    activate({ component: usb, x, y }, { current, actions, view }) {
      if (current !== 'Controller') {
        view('Controller');
        if (usb.mounted && usb.page === null) usb.tap(0, 0, actions.upload);
      } else usb.tap(x, y, actions.upload);
    },
    wheel({ component: usb }, event) {
      if (usb.page === null) return false;
      usb.turn(Math.sign(event.deltaY));
      return true;
    },
  },
  encoder: {
    rotary: true,
    hint: ({ component }) => [component.spec.id + ' · Jog dial', 'Drag to turn · Scroll to jog'],
    cursor: () => 'ew-resize',
    paused: controller.paused,
    activate: (_, { view }) => view('Controller'),
    drag({ machine, component: { position, spec } }, { dialDrag }) {
      return dialDrag('z', (angle, delta, event) => {
        const turns = angle === null ? delta / 44 : angle / tau;
        machine.command(spec.id, position + turns * spec.pitch * (event.shiftKey ? 10 : 1));
      }, 13);
    },
    wheel({ machine, component }, event) {
      machine.jog(component.spec.id, -Math.sign(event.deltaY || event.deltaX), true);
      return true;
    },
  },
  block: {
    hint: ({ machine }) => [machine.blank.material + ' blank', machine.canPosition ? 'Drag across the table' : 'Loosen the step clamps to move'],
    cursor: ({ machine }) => machine.canPosition ? 'grab' : 'not-allowed',
    outline: ({ machine }) => machine.canPosition ? undefined : 'hidden',
    blocked: ({ machine }) => !machine.canPosition,
    drag: ({ machine }, { planeDrag }) => planeDrag([machine.setup.x, machine.setup.z], (x, z) => machine.moveStock(x, z)),
  },
  grip: {
    ...grip,
    hint({ machine, component, stud }) {
      if (!stud) return grip.hint({ component });
      return ['Step clamp', machine.canPosition ? 'Drag along T-slot · Click to clamp' :
        component.moving ? 'Moving' : 'Click to release clamps'];
    },
    cursor: ({ machine, stud }) => stud && !machine.canPosition ? 'pointer' : 'ew-resize',
    dragCursor: ({ machine }) => machine.canPosition ? 'grabbing' : 'not-allowed',
    drag: (action, context) => action.stud ?
      context.planeDrag([action.stud.x, action.stud.z], x => action.machine.moveStepClamp(action.stud, x), true) : grip.drag(action),
  },
  millRack: {
    hint: () => ['End mills', 'Click to toggle close-up'],
    paused: (_, current) => ({ view: toggleView('Tools', current) }),
    activate: (_, { current, view }) => view(toggleView('Tools', current)),
  },
  millBit: {
    hint: ({ machine, component: { spec, socket } }) => [spec.name, machine.tool === spec
      ? socket === false ? 'Click to remove cutter' : 'Click to return to block' : 'Click to fit in collet'],
    activate: ({ machine, component }) => machine.selectCutter(component.spec),
  },
};
