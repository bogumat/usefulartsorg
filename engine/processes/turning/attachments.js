import { bindDrills } from './tool-rack.js';
import { mm, tau } from '../../mechanics/mechanics.js';
import { box, cylinder, detachPart, group, metal, mount } from '../../rendering/tooling.js';

const steel = metal(0xbfc7ce), iron = metal(0x485058), black = metal(0x191d23, .5);
function disc(parent, material, z, r, h) {
  cylinder(parent, material, 0, 0, z, r, h).rotation.x = Math.PI / 2;
}

function drillChuck(body, spec, slide, node, control) {
  const { length } = spec;
  // Threaded rear boss and a three-jaw nose on the original knurled body.
  disc(body, iron, 3.5, 8.2, 7.1);
  disc(body, black, length, 5.8, .15);
  const jaws = [];
  for (let i = 0; i < 3; i++) {
    const guide = group(body, 'Jaw guide', 0, 0, length);
    guide.rotation.z = i * tau / 3;
    jaws.push(box(guide, steel, 0, 0, .2, 2.5, 2.7, .5, .15));
  }
  const holder = group(body, 'Twist drill', 0, 0, length);
  const update = bindDrills(slide, spec, holder, node, control);
  return () => {
    update();
    for (const jaw of jaws) jaw.position.x = slide.bit ? slide.bit.radius + 1.25 : 4.15;
  };
}

// The rack and quill share a single instance of each accessory. The tool
// axis is local +Z on the board and points down the bed (−X) when fitted.
export function bindAttachment(machine, slide, spec, node, control) {
  const socket = slide.spec.socket, rack = node(socket.rack), quill = node(socket.node);
  const body = mount(rack, spec.name);
  body.position.fromArray(spec.rack).multiplyScalar(mm);
  let tip;
  for (const name of spec.parts) {
    const part = detachPart(body, node(name), v =>
      v.z > -.1 && v.z < spec.length + .1 && v.x*v.x + v.y*v.y < spec.radius ** 2);
    if (name === spec.rotating) {
      tip = group(body, 'Centre point');
      tip.add(part);
    }
  }
  const load = spec.bits && drillChuck(body, spec, slide, node, control);
  const peg = mount(rack, spec.name + ' peg');
  peg.position.copy(body.position);
  disc(peg, iron, -.45, 8, 1.2);
  disc(peg, steel, 4, 3.6, 8);
  const component = { spec, slide };
  control(body, 'attachment', component);
  control(peg, 'attachment', component);
  return () => {
    const fitted = slide.tool === spec;
    const parent = fitted ? quill : rack;
    if (parent !== body.parent) {
      parent.add(body);
      body.position.fromArray(fitted ? socket.origin : spec.rack).multiplyScalar(mm);
      body.rotation.y = fitted ? -Math.PI / 2 : 0;
    }
    peg.visible = fitted;
    load?.();
    if (tip && fitted && slide.secured && machine.secured && machine.toolGap(slide) < machine.axes[socket.feed].quantum) {
      tip.rotation.z = machine.drive.angle;
    }
  };
}
