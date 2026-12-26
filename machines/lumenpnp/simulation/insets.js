import { clamp } from '../../../engine/mechanics/mechanics.js';

// Match the workshop's stacked layout, including short landscape phones.
export const phoneScreen = globalThis.matchMedia?.('(max-width: 740px), (pointer: coarse) and (max-height: 540px)');

const aspect = 3 / 2;
function limits(width, height) {
  const gap = width < 600 ? 6 : 14;
  const max = Math.max(0, Math.floor(Math.min(width - gap * 2, (height - gap * 2) * aspect)));
  const min = Math.min(max, width < 600 ? 86 : 132);
  const initial = Math.min(270, width * .27, Math.max(86, height * .46));
  return { gap, min, max, initial };
}

// Keep a fraction of the available travel, so a feed parked against an
// edge stays there when folding the controls or changing the main view.
// Save the requested width separately so a temporary shrink is reversible.
export class InsetLayout {
  constructor() {
    this.front = 'up';
    this.down = { x: 0, y: 1 };
    this.up = { x: 1, y: 1 };
  }

  rect(id, width, height) {
    const { gap, min, max, initial } = limits(width, height);
    const pose = this[id];
    const w = Math.floor(clamp(pose.width ?? initial, min, max));
    const h = Math.round(w / aspect);
    const x = gap + Math.round(pose.x * (width - w - 2 * gap));
    const y = gap + Math.round(pose.y * (height - h - 2 * gap));
    return { x, y, w, h };
  }

  // Pointer deltas always refer to the original gesture, even when the
  // pointer has crossed a boundary and the window has stopped following it.
  change(id, width, height, start, dx, dy, corner) {
    const { gap, min, max } = limits(width, height);
    let { x, y, w, h } = start;
    if (corner) {
      const west = corner.endsWith('w'), north = corner.startsWith('n');
      const horizontal = west ? -dx : dx;
      const vertical = (north ? -dy : dy) * aspect;
      const delta = Math.abs(horizontal) > Math.abs(vertical) ? horizontal : vertical;
      w = Math.round(clamp(w + delta, min, max));
      h = Math.round(w / aspect);
      if (west) x += start.w - w;
      if (north) y += start.h - h;
    } else {
      x += dx;
      y += dy;
    }
    const relative = (point, span) => clamp((point - gap) / Math.max(1, span - 2 * gap), 0, 1);
    this[id] = { x: relative(x, width - w), y: relative(y, height - h), width: w };
    this.front = id;
  }

  reset(id) {
    this[id] = { x: id === 'down' ? 0 : 1, y: 1 };
  }
}
