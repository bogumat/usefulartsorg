import { Vector3 } from '../../rendering/three.js';
import { mm, tau } from '../../mechanics/mechanics.js';
import { batch, box, cylinder, detachPart, group, metal, mount } from '../../rendering/tooling.js';

const chrome = metal(0xc7ced5, .86, .23), dark = metal(0x202328, .5, .36);
const steel = metal(0x737f8a), brass = metal(0xe5a54a);
const up = new Vector3(0, 1, 0);

function swivel(parent, name) {
  const joint = group(parent, name);
  const disc = (z, r, depth, finish, sides = 32) => {
    cylinder(joint, finish, 0, 0, z, r, depth, sides).rotation.x = Math.PI / 2;
  };
  disc(0, 10, 16, dark);
  disc(8, 7.5, 2, steel);
  disc(12, 4, 7, chrome);
  disc(16, 6, 5, dark);
  box(joint, dark, 0, 0, 16, 9, 25, 5, 2).rotation.z = .52;
  disc(18.7, 2.5, .9, steel, 6);
  batch(joint);
  return joint;
}

function link(parent, name, length) {
  const arm = group(parent, name);
  cylinder(arm, chrome, 0, length/2, 0, 4.1, length);
  for (const y of [11, length - 11]) {
    cylinder(arm, steel, 0, y, 0, 5.2, 7);
    cylinder(arm, dark, 0, y, 0, 5.25, 1.2);
  }
  batch(arm);
  return arm;
}

// Intersect the two fixed-radius reach spheres. Pick the high elbow on
// their circle of intersection so both links stay above the machine.
function poseArm(a, b, elbow, lower, upper, [l1, l2]) {
  const axis = new Vector3().subVectors(b, a);
  const d = axis.length();
  axis.divideScalar(d);
  const along = (d*d + l1*l1 - l2*l2) / (2*d);
  const h = Math.sqrt(Math.max(0, l1*l1 - along*along));
  const bend = up.clone().addScaledVector(axis, -axis.y).normalize();
  elbow.copy(a).addScaledVector(axis, along).addScaledVector(bend, h);
  lower.position.copy(a);
  upper.position.copy(elbow);
  lower.quaternion.setFromUnitVectors(up, axis.subVectors(elbow, a).normalize());
  upper.quaternion.setFromUnitVectors(up, axis.subVectors(b, elbow).normalize());
}

export function bindIndicator(machine, base, node, control) {
  const gauge = machine.gauge, { spec } = gauge;
  const root = group(base, 'Indicator stand');
  const stand = mount(root, 'Indicator post');
  // Retain the original magnetic base. Remove the baked-in arm and
  // fasteners from the shared cabinet materials before adding moving links.
  const part = (name, contains, keep = false) => detachPart(stand, node('ToolBoard_' + name), contains, keep);
  part('Bakelite', p => p.y < 65, true);
  part('Satin', () => true, true);
  part('Hub', p => p.x > 40 && p.x < 72 && p.y > 21 && p.y < 46 && p.z > -39 && p.z < -31, true);
  part('Bakelite', () => true);
  part('Chrome', p => p.x > 0 && p.z > -90);
  for (const name of ['Grip', 'Black_oxide']) {
    part(name, p => p.x > 10 && p.x < 76 && p.y > 99 && p.y < 250 && p.z > -69);
  }
  const [x, , z] = spec.post;
  cylinder(stand, chrome, x, 145.5, z, 4.8, 175);
  cylinder(stand, steel, x, 59, z, 7.1, 3);
  const pad = box(stand, dark, 56, 4, -84, 67, 8, 75, 1);
  const lower = link(stand, 'Indicator lower arm', spec.links[0]);
  const upper = link(stand, 'Indicator upper arm', spec.links[1]);
  const collar = swivel(stand, 'Indicator collar'), elbow = swivel(stand, 'Indicator elbow');
  const socket = group(stand, 'Indicator wrist');
  cylinder(socket, dark, 0, 0, 0, 7.5, 15).rotation.x = Math.PI / 2;
  cylinder(socket, steel, 0, 0, 8, 5.5, 5).rotation.x = Math.PI / 2;
  batch(socket);

  const head = node(spec.node);
  root.add(head);
  const plunger = mount(head, 'Indicator plunger');
  detachPart(plunger, node('StandIndicator_Chrome'), p => p.y < -45);
  detachPart(plunger, node('StandIndicator_Hub'), p => p.y < -55);
  const needle = group(head, 'Indicator hand');
  needle.add(node('StandIndicator_Grip'));
  const counter = mount(head, 'Indicator turns');
  counter.position.set(0, -8.5 * mm, 7.58 * mm);
  box(counter, dark, 0, 1.6, 0, .38, 5.4, .15);
  cylinder(counter, brass, 0, 0, .07, .65, .18).rotation.x = Math.PI / 2;

  control(head, 'indicator', gauge);
  control(plunger, 'probe', gauge);
  for (const part of [stand, collar, lower, elbow]) control(part, 'collar', gauge);
  for (const part of [upper, socket]) control(part, 'arm', gauge);

  let cabinet = false, inspectingRack = false;
  return {
    show(show, rack) { cabinet = show; inspectingRack = rack; },
    update() {
      root.visible = !inspectingRack && (gauge.active || cabinet);
      if (!root.visible) return;
      pad.visible = !cabinet;
      const { active, height, station } = gauge;
      const { stroke } = gauge.measure(machine.stock);
      const [ox, oy, oz] = spec.origin;
      if (active) head.position.set(ox + station, oy + spec.reach + height, oz);
      else head.position.fromArray(spec.parked);
      head.rotation.z = active ? 0 : -20 * tau / 360;
      socket.position.copy(head.position);
      socket.position.z -= spec.back;
      head.position.multiplyScalar(mm);
      collar.position.set(x, gauge.collar, z);
      poseArm(collar.position, socket.position, elbow.position, lower, upper, spec.links);
      plunger.position.y = stroke * mm;
      // Compensate for the needle's as-modelled 26.4° offset. One revolution
      // represents 1 mm on the main scale and 10 mm on the small counter.
      needle.rotation.z = -26.4 * tau / 360 - (stroke - gauge.reference) * tau / spec.perTurn;
      counter.rotation.z = -stroke * tau / spec.travel;
    },
  };
}
