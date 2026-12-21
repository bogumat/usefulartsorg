import { clamp, tau } from '../mechanics/mechanics.js';

// Bind static controls and parts created later in the same machine context.
// Keep target identity intact (picking, depth masks and dragging share it).
export class ControlTargets extends Map {
  constructor(machine) {
    super();
    this.machine = machine;
  }
  set(object, action) {
    action.machine = this.machine;
    return super.set(object, action);
  }
}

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

export function interactionFor(action) {
  return action.machine?.spec?.interactions?.[action.kind] ?? shared[action.kind] ?? {};
}

// Paused handlers only describe a read-only destination. Never dispatch
// an ordinary click when a new control has no inspection behaviour.
export function pausedInspection(action, current) {
  return interactionFor(action).paused?.(action, current);
}

export function actionHint(action, current) {
  const hint = interactionFor(action).hint;
  if (hint) return hint(action, current);
  // Self-contained controls can provide their own dynamic label.
  const { component } = action;
  return [component?.title ?? action.object?.name ?? action.kind, component?.hint?.() ?? ''];
}

export const toggleView = (name, current) => current === name ? 'Fit' : name;

export const loosePart = {
  loose: true,
  hint: ({ component: part }) => [part.stock.spec.material + ' · ' + (part.stock.spec.label ?? 'Part') + ' ' + part.id,
    'Drag to move · Click to inspect or delete'],
  cursor: () => 'grab',
  paused: ({ component }) => ({ piece: component }),
  activate: ({ component }, { actions }) => actions.inspect(component),
};

const detail = {
  rotary: true,
  cursor: () => 'ew-resize',
  paused: ({ object }) => ({ view: 'Detail', focus: object }),
  activate: ({ object }, { view }) => view('Detail', object),
};

export function swivelDrag(machine, slide) {
  const initial = slide.position;
  return (dx, dy, event) => machine.moveSlide(slide, initial + dominant(dx, dy) * (event.shiftKey ? .05 : .3));
}
export const dominant = (dx, dy) => Math.abs(dx) > Math.abs(dy) ? dx : dy;
const direction = event => -Math.sign(event.deltaY || event.deltaX);

function slideDrag({ machine, component: slide }, { slideProjection }) {
  if (slide.spec.angular) return swivelDrag(machine, slide);
  const delta = slideProjection(slide), initial = slide.position;
  return (dx, dy) => machine.moveSlide(slide, initial + delta(dx, dy));
}

export function travelDrag({ machine, component: axis }, { slideProjection }) {
  const delta = slideProjection(axis), initial = axis.position;
  return (dx, dy) => machine.move(axis.spec.id, initial + delta(dx, dy));
}

export const grip = {
  hint: ({ component }) => [component.spec.name, (component.target > 0 ? 'Click to clamp' : 'Click to release') + ' · Drag to adjust'],
  cursor: () => 'ew-resize',
  activate: ({ machine, component }) => machine.setFixture(component.target > 0 ? 0 : 1, true),
  drag({ machine, component }) {
    const initial = component.value;
    return (dx, dy) => machine.setFixture(initial + dominant(dx, dy) / 120);
  },
};

// Shared mechanical controls. Bind machine-specific controls by kind in
// spec.interactions. Only registered handlers get to change machine state.
const shared = {
  part: loosePart,
  button: {
    hint: (action, current) => action.hint(action, current),
    activate: (action, context) => action.activate(action, context),
  },
  axis: {
    ...detail,
    hint: ({ component: { spec } }) => [spec.id + ' · ' + spec.name, 'Drag to feed · Click to inspect'],
    drag({ machine, component: axis }, { dialDrag }) {
      const { spec, position } = axis;
      return dialDrag(spec.wheel.axis, (angle, delta, event) => {
        const turns = angle === null ? delta / 44 : angle / tau;
        machine.move(spec.id, position + turns * spec.pitch * (event.shiftKey ? 10 : 1) * spec.clockwise);
      });
    },
    wheel({ machine, component: axis }, event) {
      machine.move(axis.spec.id, axis.position + direction(event) * (event.shiftKey ? axis.spec.pitch : axis.increment));
      return true;
    },
  },
  speed: {
    ...detail,
    hint: ({ component }) => [component.spec.name + ' speed', 'Drag to set RPM · Click to inspect'],
    drag({ component: motor }, { dialDrag }) {
      const { range, dial } = motor.spec, initial = motor.target;
      return dialDrag(dial.axis, (angle, delta) => {
        const fraction = angle === null ? delta / 215 : angle / dial.sweep;
        motor.setSpeed(initial + fraction * (range[1] - range[0]));
      });
    },
    wheel({ component }, event) {
      component.setSpeed(component.target + direction(event) * (event.shiftKey ? 100 : 10));
      return true;
    },
  },
  power: {
    pick(action, hit) {
      const contact = action.component.spec.power.contact;
      return contact ? { ...action, mode: contact(action.object.worldToLocal(hit.point)) } : action;
    },
    hint({ component, mode }) {
      const { spec } = component;
      if (!spec.positions) return [spec.name, component.enabled ? 'Click to stop' : 'Click to start'];
      const position = spec.positions.find(p => p.mode === mode);
      const name = spec.name + ' · ' + position.label;
      return [name, mode === 'off' ? 'Click to stop' : 'Click for ' + component.belt[mode] + ' RPM'];
    },
    activate: ({ component, mode }, { actions }) => actions.power(component, mode),
  },
  panel: {
    hint: ({ component }) => [component.spec.name, (component.target > .5 ? 'Click to close' : 'Click to open') + ' · Drag to adjust'],
    cursor: ({ component }) => component.spec.drag[1] ? 'ns-resize' : 'ew-resize',
    activate: ({ component }) => component.set(component.target > .5 ? 0 : 1, true),
    drag({ component }, { width }) {
      const [x, y] = component.spec.drag, initial = component.value;
      return (dx, dy) => component.set(initial + (x * dx + y * dy) / clamp(width * .24, 105, 240));
    },
  },
  slide: {
    hint({ component: { spec, released } }) {
      return [spec.name, spec.angular ? released ? 'Drag to swivel' : 'Unbolt to change angle'
        : released ? 'Drag along the bed' : 'Unbolt the base to slide'];
    },
    cursor: ({ component }) => component.released ? 'ew-resize' : 'not-allowed',
    activate: ({ machine, component }) => machine.moveSlide(component, component.position),
    drag: slideDrag,
  },
  bolt: {
    hint: ({ component: { spec, released } }) => [spec.name + ' clamp', !released ? 'Click to unbolt'
      : spec.angular ? 'Click to tighten · Drag to swivel' : 'Click to tighten · Drag to slide'],
    activate: ({ machine, component }) => machine.toggleClamp(component),
    drag: slideDrag,
  },
  grip,
};
