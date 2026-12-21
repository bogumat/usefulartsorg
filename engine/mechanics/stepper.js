import {
  CanvasTexture, CatmullRomCurve3, ExtrudeGeometry, MeshStandardMaterial,
  PlaneGeometry, Shape, SRGBColorSpace, TubeGeometry, Vector3,
} from '../rendering/three.js';
import { batch, box, cylinder, group, mesh, metal, mount } from '../rendering/tooling.js';
import { mm } from './mechanics.js';

const aluminium = metal(0xbfc3c4, .74, .38), satin = metal(0x969ea1, .78, .3);
const oxide = metal(0x18191b, .48, .32), stack = metal(0x202629, .64, .44);
const socket = metal(0xe0ddd1, .06, .46);
// Order at the six-way motor connector, per Sherline drawing 67127, fig. 3.
const leads = [0xdb661c, 0x15212a, 0x34749b, 0xeeb434, 0xe0dfd6, 0xb1312c].map(c => metal(c, .15));
const up = new Vector3(0, 1, 0);

// The stepped perimeter clears the four tie rods. Extrude along local +Y,
// the shaft direction. Values below are millimetres from the 8540 IGES.
function lamination(length) {
  const profile = new Shape();
  const a = 28.57, b = 19.5;
  profile.moveTo(-b, -a);
  for (let i = 0; i < 4; i++) {
    const p = (x, y) => [[x,y], [-y,x], [-x,-y], [y,-x]][i];
    profile.lineTo(...p(b, -a));
    profile.lineTo(...p(b, -b));
    profile.lineTo(...p(a, -b));
  }
  profile.closePath();
  const depth = length - 1.4;
  const shape = new ExtrudeGeometry(profile, { depth, bevelSize: .7, bevelThickness: .7, bevelSegments: 3 });
  return shape.translate(0, 0, -depth / 2).rotateX(-Math.PI / 2);
}

function socketHead(parent, x, y, z, radius, sign) {
  cylinder(parent, satin, x, y, z, radius, 1.5, 24);
  cylinder(parent, oxide, x, y + sign * .77, z, radius * .56, .15, 6);
}

function motorBody(root, spec) {
  // 67102 tapered mount, 2.25-inch flange and standard 67127 motor.
  cylinder(root, oxide, 0, 18.415, 0, 25.4, 36.83, 64, 20.32);
  cylinder(root, oxide, 0, 38.415, 0, 25.4, 3.17, 64);
  box(root, oxide, 0, 42.54, 0, 57.15, 5.08, 57.15, 2);
  box(root, aluminium, 0, 49.21, 0, 57.15, 8.26, 57.15, 2.7);
  mesh(root, stack, lamination(33.66), 0, 70.17, 0);
  mesh(root, aluminium, lamination(11.1), 0, 92.55, 0);
  for (const x of [-1,1]) for (const z of [-1,1]) {
    const hole = 23.55;
    socketHead(root, x * hole, 54.1, z * hole, 3.8, 1);
    cylinder(root, oxide, x * hole, 40.1, z * hole, 2.4, .4, 18);
    socketHead(root, x * 15.5, 98.65, z * 23.5, 2.5, 1);
  }
  cylinder(root, satin, 0, 98.8, 0, 18.92, 1.4);
  cylinder(root, oxide, 0, 99.4, 0, 11.5, 1.1);
  cylinder(root, satin, 0, 106, 0, 3.175, 17.5);
  cylinder(root, satin, 0, -spec.screw / 2, 0, 3.175, spec.screw, 24);

  // The flexible part of the lead starts at this ferrule and runs to the controller.
  const side = spec.socket;
  box(root, aluminium, side * 26, 92.4, 0, 14.5, 11.1, 22.1, 1.4);
  box(root, socket, side * 34, 92.5, 0, 3.5, 7.2, 16, .6);
  const outlet = group(root, 'Outlet', spec.socket * 42, 94, 0);
  const leadStart = outlet.position;
  cylinder(root, oxide, spec.socket * 42, 94, 0, 3.7, 6, 20).rotation.z = Math.PI / 2;
  for (const [i, material] of leads.entries()) {
    const z = (i - 2.5) * 2.35;
    const wire = new CatmullRomCurve3([new Vector3(side*35,92.5,z), new Vector3(side*37,92.5,z*.8), leadStart]);
    mesh(root, material, new TubeGeometry(wire, 5, .72, 6), 0,0,0);
  }
  batch(root);
}

// Small printed specification plate on the laminated case, as on the actual motor.
function dataPlate(root, id, axis) {
  if (typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  canvas.width = 288; canvas.height = 168;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#c6c9c8'; ctx.fillRect(0, 0, 288, 168);
  ctx.fillStyle = '#151516'; ctx.font = 'bold 31px monospace';
  ctx.fillText('STEPPING MOTOR', 14, 38);
  ctx.fillRect(13, 51, 262, 4);
  ctx.font = 'bold 23px monospace';
  ctx.fillText('67127    NEMA 23', 14, 85);
  ctx.fillText('1.8°   2.0 A/PH', 14, 118);
  ctx.fillText(id + ' AXIS    200 STEP', 14, 150);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  const sign = axis === 'z' ? -1 : 1;
  const tag = mesh(root, new MeshStandardMaterial({ map, roughness: .72 }), new PlaneGeometry(28,16.4), 0,70,sign*29.35);
  if (sign < 0) tag.rotation.y = Math.PI;
  if (axis === 'x') tag.rotation.z = Math.PI/2;
}

export function fitStepper(wheel, spec, axis, node) {
  const { id, wheel: { axis: direction } } = axis.spec;
  const unit = new Vector3();
  unit[direction] = 1;
  const casing = mount(wheel.parent, 'Stepper' + id);
  const manual = wheel.position.clone();
  casing.position.copy(manual).addScaledVector(unit, -spec.inset * mm);
  casing.quaternion.setFromUnitVectors(up, unit);
  motorBody(casing, spec);
  dataPlate(casing, id, direction);
  // Handwheel faces are 123.82 mm from the ways. Keep the screw in place
  // and move only the wheel to the rear shaft, clear of the fixed housing.
  const rear = casing.position.clone().addScaledVector(unit, 123.82 * mm);
  const bearing = node(spec.bearing), steel = node(wheel.name + '_Steel_details');
  const grip = node(wheel.name + '_grip'), gripScale = grip.scale.clone();
  const gripPosition = grip.position[direction];
  const rim = node(wheel.name + '_rim'), alloy = rim.material;
  let fitted;
  return enabled => {
    if (enabled === fitted) return;
    fitted = enabled;
    casing.visible = enabled;
    bearing.visible = steel.visible = !enabled;
    wheel.position.copy(enabled ? rear : manual);
    rim.material = enabled ? oxide : alloy;
    // The manual Z wheel is 2½ inches. CNC uses 2 inches on all axes.
    if (spec.smallWheel) {
      wheel.scale.set(enabled ? .8 : 1, 1, enabled ? .8 : 1);
      grip.position[direction] = enabled ? 9.525 * mm : gripPosition;
      grip.scale.copy(gripScale);
      if (enabled) grip.scale[direction] *= 9.525 * mm / gripPosition;
    }
  };
}
