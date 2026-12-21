import {
  CanvasTexture,
  ExtrudeGeometry,
  MeshStandardMaterial,
  PlaneGeometry,
  Shape,
  SRGBColorSpace,
} from '../../rendering/three.js';
import { box, collet, cylinder, endMill, group, mesh, mount } from '../../rendering/tooling.js';

// Continuous growth rings through the block, including the two end-grain faces.
function timber() {
  const wood = new MeshStandardMaterial({ color: 0xac6636, roughness: 0.68 });
  wood.onBeforeCompile = shader => {
    shader.vertexShader =
      'varying vec3 board;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n board = position;');
    shader.fragmentShader =
      'varying vec3 board;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      float r = length(board.yz + vec2(6., 20.)) + .42*sin(board.x*.08 + board.y*.09)
        + .07*sin(board.x*.26+board.y*.36) + .14*cos(board.z*.42 + board.x*.07);
      float growth = 0.5+0.5*sin(r*3.2 + .6*sin(r*.9));
      diffuseColor.rgb *= .88 + .12*growth - .28*pow(growth,8.) + .035*sin(r*18.);
      `,
      );
  };
  return wood;
}

function mark(parent, diameter, x) {
  if (typeof document === 'undefined') return;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 50px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#3c1e09';
  ctx.fillText('Ø' + diameter, 64, 50);
  const map = new CanvasTexture(c);
  map.colorSpace = SRGBColorSpace;
  const ink = new MeshStandardMaterial({ map, transparent: true, depthWrite: false });
  mesh(parent, ink, new PlaneGeometry(16, 8), x, 15, 20.86);
}

export function bindMillRack(machine, tools, node, control) {
  const spec = machine.spec.toolRack;
  const block = mount(node(spec.node), 'End mill block');
  block.position.set(spec.focus[0] / 1000, 0, spec.focus[2] / 1000);
  const timberFace = new Shape();
  timberFace.moveTo(-64, -20).lineTo(64, -20).lineTo(64, 20).lineTo(-64, 20).closePath();
  const index = machine.process.tools
    .filter(t => t.shape === 'flat' && t !== machine.process.tools[0])
    .sort((a, b) => a.radius - b.radius);
  const dark = new MeshStandardMaterial({ color: 0x432614 });
  const sockets = new Map(
    index.map((tool, i) => {
      const x = (i - 2.5) * 21,
        radius = Math.max(3, tool.radius) + 1.18;
      const hole = new Shape();
      hole.absarc(x, 0, radius, 0, 2 * Math.PI, true);
      timberFace.holes.push(hole);
      const seat = group(block, tool.name + ' socket', x, 0, 0);
      cylinder(seat, dark, 0, 7, 0, radius + 0.5, 1);
      // Pick the mouth of the empty socket even at a shallow camera angle.
      cylinder(seat, dark, 0, 26, 0, radius + 0.6, 0.5, 24).layers.set(1);
      mark(block, 2 * tool.radius, x);
      const hit = box(seat, dark, 0, 41, 0, 15, 22, 11);
      hit.layers.set(1);
      control(seat, 'millBit', { machine, spec: tool });
      return [tool, { seat, hit }];
    }),
  );
  const body = new ExtrudeGeometry(timberFace, {
    depth: 24,
    bevelSize: 0.8,
    bevelThickness: 1,
    bevelSegments: 3,
  });
  mesh(block, timber(), body.rotateX(-Math.PI / 2), 0, 1, 0);
  control(block, 'millRack', machine);
  const holder = group(tools, 'Collet');
  collet(holder);
  control(holder, 'millRack', machine);
  const extras = group(block, 'Additional cutters');
  extras.visible = false;
  const bits = machine.process.tools.map(tool => {
    const bit = endMill(tools, tool);
    const socket = sockets.get(tool);
    control(bit, 'millBit', { machine, spec: tool, socket: !!socket });
    return () => {
      const fitted = tool === machine.tool;
      const parent = fitted ? tools : socket?.seat ?? extras;
      if (bit.parent !== parent) parent.add(bit);
      bit.rotation.x = fitted ? 0 : Math.PI;
      bit.position.y = fitted ? 0 : -14;
      if (socket) socket.hit.visible = !fitted;
    };
  });
  return () => {
    for (const update of bits) update();
  };
}
