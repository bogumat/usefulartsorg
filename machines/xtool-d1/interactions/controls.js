import { toggleView, travelDrag } from '../../../engine/interactions/interactions.js';

export const interactions = {
  travel: {
    pick(action, hit, { paused }) {
      const { machine, component } = action;
      if (paused || machine.adjustable || (machine.focusLoose && component === machine.axes.X)) return action;
    },
    hint({ component: { spec }, machine }) {
      if (spec.id !== 'X') return [spec.id + ' · ' + spec.name, 'Drag to move · Click for head view'];
      return machine.focusLoose ? ['Module height', 'Drag up or down'] : ['Laser head', 'Drag in X and Y · Click for head view'];
    },
    cursor: ({ machine, component }) => machine.focusLoose && component === machine.axes.X ? 'ns-resize' : 'move',
    paused: (_, current) => ({ view: toggleView('Head', current) }),
    activate: (_, { current, view }) => view(toggleView('Head', current)),
    drag(action, context) {
      const { machine, component } = action;
      if (component !== machine.axes.X) return travelDrag(action, context);
      if (!machine.focusLoose) return context.planeDrag(machine.pointer, (x, y) => machine.aim([x, y]));
      const initial = machine.settings.lift;
      return (_, dy) => machine.setLift(initial + dy * context.mmPerPixel);
    },
  },
  workpiece: {
    hint({ machine, component }) {
      const number = machine.sheets.length > 1 ? ' · ' + (machine.sheets.indexOf(component) + 1) : '';
      return [component.blank.name + number, machine.running ? 'Drag while cutting'
        : 'Drag to move · Click to ' + (machine.sheet === component ? 'inspect' : 'select')];
    },
    cursor: () => 'grab',
    outline: ({ machine, component }, hover) => machine.sheets.length > 1 && machine.sheet === component &&
      hover?.kind !== 'workpiece' ? 'hot' : undefined,
    paused({ machine, component }) {
      if (machine.sheet !== component) return;
      const piece = machine.onBed;
      if (piece) return { piece };
    },
    activate({ machine, component }, { actions }) {
      const selected = machine.sheet === component;
      machine.sheet = component;
      if (selected && !machine.running) actions.inspect(machine.onBed);
    },
    drag: ({ component, machine }, { planeDrag }) => planeDrag(component.position, (x, z) => machine.moveSheet(component, x, z)),
  },
  laserControl: {
    hint: ({ component }) => [component.title, component.hint()],
    activate: ({ component }, { view, current }) => component.activate(view, current),
    hold: ({ machine, component }) => machine.locked && component.hold,
  },
};
