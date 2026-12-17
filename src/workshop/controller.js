import { CanvasTexture, ExtrudeGeometry, Float32BufferAttribute, MeshBasicMaterial,
  PlaneGeometry, RepeatWrapping, Shape, SRGBColorSpace, Vector3 } from '../three.js';
import { batch, box, cylinder, group, mesh, metal, mount } from './tooling.js';
import { tau } from './mechanics.js';
import { connectMotor } from './wiring.js';

const charcoal = metal(0x191d21, .52, .42), panel = metal(0x32393c, .64, .4);
const black = metal(0x080b0d, .18, .53), rim = metal(0x565d60, .83, .35);
const alloy = metal(0xb9bec1, .82, .29), brass = metal(0xd5a147, .67, .34);
const cream = metal(0xe2dfcf, .12, .51), pcb = metal(0x066338, .18, .63);
const flat = color => new MeshBasicMaterial({ color, toneMapped: false });
const lamp = flat(0x86ffad), orange = flat(0xff8a20), recess = flat(0x0e1114);
const blue = flat(0x2878c6), grey = flat(0x383d42);

// The panel and everything mounted on it use XY in millimetres, facing +Z.
function disc(parent, material, x, y, z, radius, depth, sides = 48) {
  const part = cylinder(parent, material, x,y,z, radius,depth,sides);
  part.rotation.x = Math.PI / 2;
  return part;
}
function socketScrew(parent, x, y, z, size = 1.9) {
  disc(parent, alloy, x,y,z, size, .85, 20);
  disc(parent, black, x,y,z + .44, size * .57, .08, 6);
}

// Tile a height field of deposited beads. The lid prints flat with a 45°
// top skin, the main body prints upright with horizontal layer lines.
function printedSurface(parent, plastic, lid) {
  const part = parent.children.find(p => p.material === plastic);
  const { position, normal } = part.geometry.attributes;
  const uv = new Float32BufferAttribute(new Float32Array(position.count * 2), 2);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    if (lid || Math.abs(normal.getY(i)) > .98) {
      const t = lid ? y : z;
      uv.setXY(i, (x-t)*Math.SQRT1_2/32, (x+t)*Math.SQRT1_2/(32*.62));
    } else uv.setXY(i, (x+z)/32, y/(32*.28));
  }
  part.geometry.setAttribute('uv', uv);
  if (typeof document === 'undefined') return;
  const tile = document.createElement('canvas');
  tile.width = tile.height = 512;
  const ctx = tile.getContext('2d');
  const image = ctx.createImageData(512,512);
  let seed = 127;
  const noise = () => (seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296;
  let flow;
  for (let y = 0; y < 512; y++) {
    if (!(y % 16)) flow = 168 + noise()*47;
    const bead = Math.pow(Math.sin(Math.PI*((y%16)+.5)/16), .55);
    for (let x = 0; x < 512; x++) {
      const grey = 48 + (flow-48)*bead + 21*noise();
      const i = (512*y+x)*4;
      image.data[i] = image.data[i+1] = image.data[i+2] = grey;
      image.data[i+3] = 255;
    }
  }
  ctx.putImageData(image,0,0);
  const map = new CanvasTexture(tile);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = 8;
  plastic.map = plastic.bumpMap = map;
  plastic.bumpScale = .23;
}

function roundedRect(x,y,w,h,r) {
  const path = new Shape();
  path.moveTo(x+r,y);
  path.lineTo(x+w-r,y); path.quadraticCurveTo(x+w,y,x+w,y+r);
  path.lineTo(x+w,y+h-r); path.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  path.lineTo(x+r,y+h); path.quadraticCurveTo(x,y+h,x,y+h-r);
  path.lineTo(x,y+r); path.quadraticCurveTo(x,y,x+r,y);
  return path;
}

// RP-008347, Pi 5 board envelope. The PCB stands perpendicular to the
// sloped panel. Only the two USB stacks reach the cutout in the fascia.
function pi5(parent) {
  const board = group(parent, 'Raspberry Pi 5', 50,25,-43.8);
  board.quaternion.setFromAxisAngle(new Vector3(1,1,1).normalize(), -tau/3);
  box(board, pcb, 0,0,0, 85,56,1.6,.75);
  for (const x of [-39,19]) for (const y of [-24.5,24.5]) {
    disc(board, brass, x,y,-3, 2.35,4.4,6);
    socketScrew(board, x,y,1.25,1.85);
  }
  box(board, black, -10,24.5,5, 50.8,5.1,8.4);
  box(board, alloy, -14.5,6,1.8, 15,15,2,.3);
  box(board, charcoal, 10,9,1.55, 13,13,1.5,.25);
  box(board, alloy, 36,-17.6,8.35, 19,16,15.1,.65);
  batch(board);
  for (const [y, colour, label] of [[.6, blue, 'USB 3'],[18.5, grey, 'USB 2']]) {
    const stack = group(board, label, 0,y,0);
    box(stack, alloy, 36,0,8.35, 19,13.4,15.1,.44);
    for (const z of [4.75,11.7]) {
      box(stack, recess, 45.55,0,z, .24,12,5.3);
      box(stack, colour, 45.75,0,z+1.15, .24,10.7,1.7);
      for (let i=0; i<4; i++) box(stack, brass, 45.9,i*2.35-3.52,z+.49, .1,.55,.18);
    }
    batch(stack);
  }
}

function enclosure(frame) {
  const body = metal(0x24272a, .06, .84), lid = metal(0x282c2e, .04, .83);
  const shell = group(frame, 'Chassis');
  box(shell, body, 0,6,-18, 208,5,143,2.4);
  box(shell, body, 0,53,-87, 205,96,5,1.4);
  box(shell, body, 0,101,-70, 205,5,39,2.4);
  box(shell, body, 0,17.7,51, 205,24,5,2.4);
  for (const sign of [-1,1]) {
    for (const z of [-73,39]) cylinder(shell, black, sign*89,2,z, 8,4,24);
    const side = new Shape();
    side.moveTo(-51,6); side.lineTo(87,6); side.lineTo(87,102);
    side.lineTo(51,102); side.lineTo(-51,30.7); side.closePath();
    const shape = new ExtrudeGeometry(side, { depth: 4, bevelSize: 1, bevelThickness: 1, bevelSegments: 2 });
    mesh(shell, body, shape.rotateY(Math.PI / 2), sign*101-2,0,0);
    for (let i=0; i<11; i++) box(shell, recess, sign*104,28,-46+i*5, .3,22,2.8,.14);
  }
  for (const x of [-95,95]) socketScrew(shell, x,18,53.6);
  for (let i=0; i<16; i++) box(shell, recess, 21+i*4,17,53.5, 2,10,.3,.14);
  box(shell, lamp, -82,17,53.8, 3,3,.9,.4);
  batch(shell);
  printedSurface(shell, body, false);

  const face = group(frame, 'Controller face', 0,66,0);
  face.rotation.x = -55 * tau/360;
  const deck = group(face, 'Faceplate');
  // A single opaque faceplate with a recessed 4-port USB opening.
  const fascia = roundedRect(-104,-64,208,128,5);
  fascia.holes.push(roundedRect(42,23,35,20,2));
  for (let i=0; i<8; i++) fascia.holes.push(roundedRect(36.5+i*6, -2, 3.9,14,1.85));
  const plate = new ExtrudeGeometry(fascia, { depth: 2.1, bevelSize: .75, bevelThickness: .75, bevelSegments: 3, curveSegments: 5 });
  mesh(deck, lid, plate, 0,0,.2);
  box(deck, recess, 59.5,33,-2, 38,22,2);
  box(deck, recess, 59.5,5,-2, 51,18,2);
  for (const x of [-97,97]) for (const y of [-57,57]) {
    disc(deck, recess, x,y,3.06, 3.1,.15);
    socketScrew(deck, x,y,3.34);
  }
  box(deck, black, -35,23,3, 111,63,4,1.8);
  box(deck, rim, -35,23,4.8, 106,58,1.4,.65);
  batch(deck);
  printedSurface(deck, lid, true);
  pi5(face);
  return face;
}

function encoder(face, axis, x) {
  const y = -36, id = axis.spec.id;
  const foot = group(face, id + ' scale', x,y,3.1);
  disc(foot, black, 0,0,.5, 17.3,1);
  disc(foot, rim, 0,0,1.1, 15.8,1);
  for (let i=0; i<50; i++) {
    const a = i * tau / 50;
    const major = i%5 === 0, r = major ? 20.15 : 19.55;
    box(foot, major ? cream : rim, -r*Math.sin(a),r*Math.cos(a),.14,
      major ? .9 : .49, major ? 4 : 2.7,.26).rotation.z = a;
  }
  batch(foot);
  const dial = group(face, 'Encoder' + id, x,y,5.1);
  disc(dial, black, 0,0,6, 13.8,12,64);
  for (let i=0; i<44; i++) {
    const a = i * tau / 44;
    disc(dial, charcoal, 13.7*Math.sin(a),13.7*Math.cos(a),6, .74,11.8,7);
  }
  disc(dial, alloy, 0,0,12.25, 13.25,1.4,64);
  disc(dial, rim, 0,0,13, 11.8,.35,64);
  disc(dial, panel, 0,0,13.24, 10.8,.35,64);
  box(dial, black, 0,8,13.52, 2.7,10,.32,.13);
  box(dial, orange, 0,8.2,13.77, 1.6,9.4,.36,.13);
  batch(dial);
  return dial;
}

function readout(face, machine, axes) {
  const surface = group(face, 'CNC screen', -35,23,5.6);
  if (typeof document === 'undefined') return () => {};
  const canvas = document.createElement('canvas');
  canvas.width = 656; canvas.height = 432;
  const ctx = canvas.getContext('2d');
  ctx.scale(8, 8);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  mesh(surface, new MeshBasicMaterial({ map, toneMapped: false }), new PlaneGeometry(102,54), 0,0,0);
  let previous;
  return () => {
    const moving = id => {
      const job = machine.job;
      return job ? !job.paused && job.current.from[id] !== job.current.to[id] : machine.steppers[id].moving;
    };
    const key = [machine.inches, Math.round(machine.drive.rpm), ...axes.flatMap(a =>
      [a.ticks - a.datum, moving(a.spec.id)])].join('/');
    if (key === previous) return;
    previous = key;
    ctx.fillStyle = '#071613'; ctx.fillRect(0,0,82,54);
    ctx.fillStyle = '#f68f2f'; ctx.font = 'bold 5.6px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(machine.inches ? 'IN' : 'MM', 3,6.9);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#98fbbf';
    ctx.fillText(Math.round(machine.drive.rpm) + ' RPM', 79,6.9);
    ctx.fillStyle = '#5a8d73'; ctx.fillRect(3,9,76,.45);
    axes.forEach((axis,i) => {
      const y = i * 14 + 22;
      ctx.font = 'bold 11px monospace'; ctx.fillStyle = '#f69c42';
      ctx.fillText(axis.spec.id,10,y);
      ctx.fillStyle = '#97ffbc';
      ctx.fillText(axis.display(machine.inches), 73,y);
      ctx.fillStyle = moving(axis.spec.id) ? '#ff9a3a' : '#37614b';
      ctx.fillRect(76,y-8,2,8);
    });
    map.needsUpdate = true;
  };
}

export function createController(base, machine, node, control) {
  const { controller, axes } = machine.spec.cnc;
  const assembly = mount(base, 'CNC electronics');
  const frame = group(assembly, 'Controller', ...controller.position);
  frame.rotation.y = controller.yaw * tau/360;
  const face = enclosure(frame);
  control(frame, 'controller', machine);
  const channels = Object.entries(axes).map(([id,spec], i) => {
    const axis = machine.axes[id];
    const dial = encoder(face, axis, (i - 1)*65);
    control(dial, 'encoder', axis);
    const outlet = node('Stepper' + id).getObjectByName('Outlet');
    const wire = connectMotor(assembly, frame, id, spec, outlet);
    return { axis, dial, wire };
  });
  const updateScreen = readout(face, machine, channels.map(c => c.axis));
  return () => {
    assembly.visible = machine.cnc;
    if (!machine.cnc) return;
    for (const { axis, dial, wire } of channels) {
      dial.rotation.z = -axis.angle;
      wire();
    }
    updateScreen();
  };
}
