import { BufferGeometry, Float32BufferAttribute, MeshStandardMaterial } from '../three.js';
import { clamp, tau, mm } from './mechanics.js';
import { box, cylinder, detachPart, group, makeTool, mesh, metal, mount } from './tooling.js';

const socketSteel = metal(0x494b48, .63), recess = metal(0x131618, .25);
const highSpeedSteel = new MeshStandardMaterial({
  color: 0xdce5ef, metalness: .79, roughness: .29, vertexColors: true,
});

// Sweep two polished margins and relieved lands around a narrow web. The
// flutes run out into a smooth cylindrical shank. The lips terminate on the
// same point cone the stock model uses for the bottom of the hole.
export function twistDrill(parent, bit) {
  const { radius, point, length } = bit;
  const vertices = [], shades = [], faces = [];
  const sides = 64, rows = 84;
  for (let row = 0; row <= rows; row++) {
    const h = row === 0 ? -10 : row <= rows - 5
      ? (length - point) * (row - 1) / (rows - 6) : length - point * (rows - row) / 5;
    const runout = clamp((h - 1.4) / (1.4 * radius), 0, 1);
    const cone = Math.min(1, (length - h) / point);
    const turn = Math.max(h, 0) * Math.tan(Math.PI / 6) / radius;
    for (let j = 0; j < sides; j++) {
      const u = j % (sides/2) / (sides/2);
      const angle = j * tau / sides - turn;
      const flute = u < .42 ? 0 : Math.sin((u - .42) * Math.PI / .58) ** .76;
      const relief = u < .08 ? 0 : .046;
      const r = radius * Math.min(cone, 1 - runout * (relief + .66 * flute));
      vertices.push(Math.cos(angle)*r, h, Math.sin(angle)*r);
      const polish = cone < 1 ? .95 : u < .08 ? 1 : u < .42 ? .26 : .09 + .35 * flute;
      const value = .65 + runout * (polish - .65);
      shades.push(value, value, value);
      if (row) {
        const a = row*sides + j, b = row*sides + (j+1)%sides;
        faces.push(a-sides, a, b-sides, b-sides, a, b);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new Float32BufferAttribute(shades, 3));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  return mesh(parent, highSpeedSteel, geo, 0, 0, 0);
}

// Replace only the placeholders. Their screws and wooden racks share
// material batches with other parts of the cabinet.
export function bindDrills(slide, chuck, holder, node, control) {
  const rack = mount(node(slide.spec.socket.rack), 'Drill index');
  detachPart(rack, node('ToolBoard_Steel'), ({ x, y, z }) =>
    x > -43 && x < 2 && y > 178.9 && y < 212.1 && z > -137 && z < -133, false);
  const drills = chuck.bits.map(spec => {
    const slot = group(rack, spec.name + ' socket', ...spec.rack);
    cylinder(slot, socketSteel, 0, .1, 0, spec.radius + .32, .6, 32);
    cylinder(slot, recess, 0, .43, 0, spec.radius + .07, .1, 32);
    const drill = twistDrill(slot, spec);
    drill.name = spec.name;
    const component = { slide, spec };
    control(slot, 'bit', component);
    control(drill, 'bit', component);
    // Pick a slim bit across its slot even at cabinet scale. Layer 1 is
    // queried only by the pointer ray and never drawn or highlighted.
    const target = box(slot, recess, 0, spec.length / 2, 0, 5.55, spec.length, 2*spec.radius);
    target.layers.set(1);
    return () => {
      const fitted = slide.bit === spec;
      const parent = fitted ? holder : slot;
      if (parent !== drill.parent) {
        parent.add(drill);
        drill.rotation.x = fitted ? Math.PI / 2 : 0;
        target.visible = !fitted;
      }
    };
  });
  return () => {
    holder.visible = !!slide.bit;
    for (const update of drills) update();
  };
}

// Separate the post and its clamp screw from the imported material batches.
// Tooling shares their rotation but keeps the original tip coordinates.
export function bindPost(machine, tools, node, control) {
  const slide = machine.slides.post;
  const { pivot, bolt } = slide.spec;
  const swivel = mount(node('CrossSlide'), 'Tool post');
  swivel.position.fromArray(pivot).multiplyScalar(mm);
  const screw = group(swivel, 'Tool post bolt', 0, 45, 0);
  for (const name of ['CrossSlide_Hub', 'CrossSlide_Black_oxide', 'CrossSlide_Ink']) {
    const source = node(name);
    detachPart(screw, source, v => v.y > -8 && Math.abs(v.x) < 5 && Math.abs(v.z) < 5);
    detachPart(swivel, source, v => v.y > (name === 'CrossSlide_Hub' ? 11.8 : 17) && v.x < 6 && v.z > -15);
  }
  control(swivel, 'slide', slide);
  control(screw, 'bolt', slide);
  return () => {
    swivel.rotation.y = tools.rotation.y = slide.position*tau/360;
    tools.position.fromArray(pivot).multiplyScalar(-mm).applyQuaternion(tools.quaternion).add(swivel.position);
    screw.rotation.y = bolt.turns*tau*slide.clamp.value;
    screw.position.y = 45 + bolt.lift*slide.clamp.value;
  };
}

export function bindCutters(machine, tools, node, control) {
  const { toolRack: spec } = machine.spec;
  const rack = mount(node(spec.node), 'Cutter rack');
  for (const name of ['ToolBoard_Hub', 'ToolBoard_Ways']) {
    detachPart(rack, node(name), ({ x, y, z }) =>
      x > -44 && x < 14 && y > 321 && y < 379 && z > -138 && z < -130, false);
  }
  const [standard, ...options] = machine.process.tools;
  const original = makeTool(tools, standard);
  original.position.fromArray(spec.mount);
  control(original, 'slide', machine.slides.post);
  // The packing under the tool stays in the tool post.
  box(tools, socketSteel, spec.mount[0], spec.mount[1] - 9.25, 28, 8.4, 4.5, 21, .22);
  const cutters = options.map((tool, i) => {
    const body = makeTool(rack, tool);
    const slot = [...spec.first];
    slot[0] += i * spec.pitch;
    control(body, 'cutter', { machine, spec: tool });
    return () => {
      const fitted = machine.tool === tool;
      const parent = fitted ? tools : rack;
      if (parent !== body.parent) parent.add(body);
      body.position.fromArray(fitted ? spec.mount : slot);
      body.rotation.x = fitted ? 0 : Math.PI / 2;
    };
  });
  return () => {
    original.visible = machine.tool === standard;
    for (const update of cutters) update();
  };
}
