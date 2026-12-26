import { board, fiducials, placements, pockets } from './layout.js';
import { pulseBoard, pulseFiducials, pulsePlacements, pulsePockets, lanes } from './pulse.js';

export const boards = {
  practice: {
    id: 'practice', label: 'Practice', board, fiducials, pockets,
    placements: placements.map(p => ({ ...p, type: 'resistor' })),
    lanes: [{ ...lanes[0], x: pockets[0].x, label: 'Resistor · 0603' }],
  },
  pulse: {
    id: 'pulse', label: 'Pulse 12', board: pulseBoard, fiducials: pulseFiducials,
    placements: pulsePlacements, pockets: pulsePockets, lanes,
  },
};
