import { swivelDrag } from '../../../engine/interactions/interactions.js';
import { mm } from '../../../engine/mechanics/mechanics.js';
import { Vector3 } from '../../../engine/rendering/three.js';

// Resolve a pointer drag in the vertical plane through the spindle.
// Use the projected axes for an edge-on view where the plane collapses.
function gaugeDrag({ machine, component: gauge, kind }, { rig, camera, width, height, mmPerPixel }) {
  const screen = (x, y) => rig.base.localToWorld(new Vector3(x * mm, y * mm, 0)).project(camera);
  const origin = screen(0, 0);
  const u = screen(1, 0).sub(origin), v = screen(0, 1).sub(origin);
  const det = u.x * v.y - u.y * v.x;
  const edge = Math.abs(det) < .1 * (2 / (height * mmPerPixel)) ** 2;
  let start, horizontal;
  return (dx, dy) => {
    if (!start) {
      gauge.deploy(machine.stock);
      start = { station: gauge.station, height: gauge.height, collar: gauge.collar };
      horizontal = Math.abs(dx) > Math.abs(dy);
    }
    const a = dx * 2 / width, b = dy * 2 / height;
    const x = edge ? dx * mmPerPixel : (a * v.y - b * v.x) / det;
    const y = edge ? dy * mmPerPixel : (b * u.x - a * u.y) / det;
    if (kind === 'collar') gauge.setCollar(start.collar + y);
    else {
      // Keep the preload stable when sweeping the face sideways.
      const traverse = kind === 'arm' || (kind === 'indicator' && horizontal);
      const lift = kind === 'arm' || !traverse;
      gauge.move(machine.stock, start.station + (traverse ? x : 0), start.height + (lift ? y : 0));
    }
  };
}

function gaugeControl(title, instruction, cursor) {
  return {
    cursor: () => cursor,
    hint({ component }, current) {
      if (current === 'Gauge') return [title || component.spec.name, instruction];
      return [component.spec.name, component.active ? 'Click to inspect · Drag to adjust' : 'Click to measure the bar'];
    },
    activate({ component, machine, kind }, { view, current }) {
      if (current !== 'Gauge') view('Gauge');
      else if (kind === 'indicator') component.zero(machine.stock);
      else if (kind !== 'collar') component.toggleProbe(machine.stock);
    },
    drag: gaugeDrag,
  };
}

export const interactions = {
  indicator: gaugeControl(null, 'Drag across or up · Click to zero', 'move'),
  collar: gaugeControl('Stand collar', 'Drag up or down along the post', 'ns-resize'),
  arm: gaugeControl('Indicator arm', 'Drag to position · Click to lift or seat', 'move'),
  probe: gaugeControl('Contact tip', 'Drag vertically · Click to lift or seat', 'ns-resize'),
  bit: {
    hint: ({ component: { slide, spec } }) => [spec.name, slide.bit === spec ? 'Click to return to rack'
      : slide.tool?.bits ? 'Click to fit in drill chuck' : 'Click to fit chuck and drill'],
    activate: ({ machine, component }) => machine.selectBit(component.slide, component.spec),
  },
  cutter: {
    hint: ({ machine, component: { spec } }) => [spec.name, machine.tool === spec
      ? 'Click to restore turning tool' : 'Click to fit on cross slide'],
    activate: ({ machine, component }) => machine.selectCutter(component.spec),
    drag({ machine, component }) {
      const post = machine.slides.post;
      if (machine.tool === component.spec && post?.released) return swivelDrag(machine, post);
    },
  },
  attachment: {
    hint: ({ component: { slide, spec } }) => [spec.name, slide.tool === spec
      ? 'Click to return to rack' : slide.tool ? 'Click to swap tailstock tools' : 'Click to fit to tailstock'],
    activate: ({ machine, component }) => machine.toggleAttachment(component.slide, component.spec),
  },
};
