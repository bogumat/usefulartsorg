import { toggleView } from '../../../engine/interactions/interactions.js';

const station = {
  hint: ({ component }) => [component.title, 'Click to inspect'],
  paused: ({ component }, current) => ({ view: toggleView(component.view, current) }),
  activate: ({ component }, { current, view }) => view(toggleView(component.view, current)),
};

export const interactions = {
  station,
  head: {
    ...station,
    hint: ({ machine }) => ['Dual nozzle head', machine.locked ? 'Click to follow' : 'Drag in X and Y · Click to follow'],
    cursor: ({ machine }) => machine.locked ? 'pointer' : 'move',
    drag({ machine }, { planeDrag }) {
      if (machine.locked) return;
      return planeDrag([machine.x, -machine.y], (x, z) => machine.jog(x - machine.x, -z - machine.y));
    },
  },
};
