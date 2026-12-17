import {
  BufferGeometry, CatmullRomCurve3, DoubleSide, Float32BufferAttribute,
  Mesh, MeshStandardMaterial, TubeGeometry, Vector3,
} from '../three.js';
import { around, printPoint, segments } from './printer.js';
import { mm } from './mechanics.js';
import { mesh, mount } from './tooling.js';
import { bend } from './wiring.js';

// Connect successive turns, revealing only the portion already laid down.
// Material groups are runs of one colour, so changing slots never recolours
// the part on the plate or creates a new draw call for every layer.
function samplePrint(bed, printer) {
  const positions = [], indices = [];
  for (let i = 0; i <= segments; i++) {
    const top = printPoint(i), bottom = printPoint(i - around);
    positions.push(bottom.x, bottom.z, -bottom.y, top.x, top.z, -top.y);
    const a = 2*i;
    if (i < segments) indices.push(a,a+2,a+3, a,a+3,a+1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const materials = printer.spec.ams.slots.map(slot => new MeshStandardMaterial({
    color: slot.colour, roughness: .43, side: DoubleSide,
  }));
  const part = new Mesh(geometry, materials);
  part.name = 'Vase';
  mount(bed, 'Print').add(part);
  let count = 0;
  return () => {
    const { layers } = printer;
    part.visible = layers.length > 0;
    if (count > layers.length) {
      geometry.clearGroups();
      count = 0;
    }
    while (count < layers.length) {
      const last = geometry.groups.at(-1);
      if (last?.materialIndex === layers[count]) last.count += 6;
      else geometry.addGroup(6 * count, 6, layers[count]);
      count++;
    }
    geometry.setDrawRange(0, 6 * count);
  };
}

// The poster has static lines. Bend the two workshop lines in place as
// the toolhead moves, keeping the rear bulkhead connectors stationary.
function feedLoop(base, printer) {
  const cables = mount(base, 'Moving feed');
  function line(color, radius, offset, end) {
    const curve = new CatmullRomCurve3([new Vector3(), new Vector3(), new Vector3(), new Vector3(), end]);
    const tube = new TubeGeometry(curve, 32, radius, 8);
    mesh(cables, new MeshStandardMaterial({ color }), tube, 0,0,0);
    return (x,z) => {
      const points = curve.points;
      points[0].set(x + offset, 428 + offset, z + offset);
      points[1].set(x + offset + 2, 441 + offset*.5, z + offset - 2);
      points[2].set(.64*x + 48 + offset, 451 + offset*.5, .58*z - 64);
      points[3].set(.26*x + 24 + offset, 446 + offset*.5, -131);
      curve.updateArcLengths();
      bend(tube, curve);
    };
  }
  const filament = line(0xeae5db, 2.2, 0, new Vector3(-34,431,-174));
  const power = line(0x101114, 3.3, -12, new Vector3(-21,425,-175));
  let lastX, lastZ;
  return () => {
    const x = printer.axes.X.position - 128, z = 143 - printer.axes.Y.position;
    if (lastX === x && lastZ === z) return;
    filament(x,z);
    power(x,z);
    lastX = x;
    lastZ = z;
  };
}

export function bindPrinter(model, printer) {
  const { spec, lid } = printer;
  const node = name => model.getObjectByName(name);
  const base = node(spec.base), ams = node(spec.ams.node);
  const targets = new Map();
  function control(object, kind, component) {
    targets.set(object, { object, kind, component });
  }
  const moves = Object.values(printer.axes).map(axis => {
    const { initial, slide } = axis.spec;
    const object = node(slide.node);
    control(object, 'travel', axis);
    const origin = object.position[slide.axis];
    return () => {
      object.position[slide.axis] = origin + (axis.position - initial) * slide.sign * mm;
    };
  });
  const [link] = lid.spec.links, hood = node(link.node);
  control(hood, 'panel', lid);
  const spools = spec.ams.slots.map((slot, index) => {
    const spool = node('Spool' + (index + 1));
    control(spool, 'spool', { spec: slot, index });
    return spool;
  });
  node('FeedLoop').visible = false;
  const cables = feedLoop(base, printer);
  const deposit = samplePrint(node('Bed'), printer);
  let laid = 0;
  function update(opening = lid.value) {
    ams.visible = printer.ams;
    hood.rotation[link.axis] = link.angle(opening);
    for (const move of moves) move();
    cables();
    deposit();
    if (printer.ams && laid < printer.layers.length) {
      spools[printer.slot].rotation.x += (printer.layers.length - laid) * .007;
    }
    laid = printer.layers.length;
    model.updateMatrixWorld(true);
  }
  update();
  return { node, base, targets, update };
}
