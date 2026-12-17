// Rigid bodies use centimetres internally for small-part contact tolerances.
// Poses at the boundary of the workshop are in machine-local millimetres.
import { Bar } from './stock.js';

const scale = 10, step = 1/240;
const vector = ([x,y,z]) => ({ x: x/scale, y: y/scale, z: z/scale });
const position = ({ x,y,z }) => [x*scale, y*scale, z*scale];
const identity = () => ({ x:0, y:0, z:0, w:1 });
let engine;
function physics() {
  // The rest of the workshop does not need a WebAssembly download.
  return engine ??= import('@dimforge/rapier3d-compat').then(async ({ default: R }) => {
    await R.init();
    return R;
  });
}

// The contact solids follow the same bed, saddle and slide dimensions as
// the swarf supports. Each moving group is a kinematic rigid body.
export function latheSupports() {
  return [
    { boxes: [
      [0, -4, 3, 446, 8, 282],
      [0, 20, -139, 450, 42, 4], [0, 20, 145, 450, 42, 4],
      [-224, 20, 3, 4, 42, 284], [224, 20, 3, 4, 42, 284],
      [-5, 20, 30, 364, 39, 61],
      [0, 39, 5, 370, 4, 13], [0, 39, 55, 370, 4, 13],
      [-145, 64, 30, 66, 100, 83], [-97, 87, 30, 31, 55, 55],
    ] },
    { at: m => [-22+m.axes.Z.position,0,0], boxes: [
      [0,50,41,49,19.8,154], [0,34,55,49,31,18],
    ] },
    { at: m => [-22+m.axes.Z.position,0,30+m.axes.X.position], boxes: [
      [0,65.7,10.5,49,11.8,69], [-13,85,32,21,27,27],
    ] },
    { at: m => [m.slides.tailstock.offset,0,0], boxes: [
      [152,56,30,80,30,71], [147,87,30,76,37,40],
    ] },
  ];
}

export function millSupports([x,y,z]) {
  return [
    { boxes: [[0,-4,0,540,8,420], [0,22,0,94,44,304]] },
    { at: m => [x-m.axes.X.position,y,z+m.axes.Y.position], boxes: [[0,-15,0,330,30,70]] },
  ];
}

// Compound cylinders preserve changes of section and shift the mass centre
// towards the larger end. The display and picking use the full cut mesh.
function colliders(R, stock) {
  const { length, width, height } = stock.spec;
  if (!(stock instanceof Bar)) {
    return [R.ColliderDesc.cuboid(length/20, height/20, width/20).setTranslation(0,height/20,0)];
  }
  const bands = [];
  const count = Math.min(16, Math.max(1, Math.ceil(length / 4)));
  const span = length / count;
  for (let i = 0; i < count; i++) {
    const start = Math.round(i*stock.nx/count), end = Math.round((i+1)*stock.nx/count);
    let r = 0;
    for (let j = start; j <= end; j++) r = Math.max(r, stock.field[j]);
    const previous = bands.at(-1);
    if (previous && Math.abs(r - previous.r) < .01) previous.length += span;
    else bands.push({ start:i*span, length:span, r });
  }
  return bands.map(({ start, length, r }) => {
    const centre = start + length/2;
    const solid = 1 - (stock.innerRadius(centre) / r) ** 2;
    return R.ColliderDesc.cylinder(length/20, r/scale)
      .setRotation({ x:0, y:0, z:Math.SQRT1_2, w:Math.SQRT1_2 })
      .setTranslation(centre/scale,0,0).setDensity(Math.max(.01, solid));
  });
}

export class LooseParts {
  constructor(supports) {
    this.supports = supports;
    this.items = [];
    this.nextId = 1;
    this.elapsed = 0;
    this.active = false;
  }
  release(machine, { stock, offset }) {
    const origin = machine.process.stockOrigin(machine);
    const part = { id: this.nextId++, stock, position: offset.map((v,i) => origin[i]+v),
      rotation: identity(), velocity: [0,0,0],
      spin: { x: stock instanceof Bar ? -machine.drive.visualSpeed : 0, y:0, z:0 } };
    this.add(part);
    return part.id;
  }
  add(part) {
    this.items.push(part);
    this.nextId = Math.max(this.nextId,part.id+1);
    this.active = !this.failed;
    this.ready ??= physics().then(R => { this.R = R; }).catch(error => {
      console.error('Part physics unavailable', error);
      this.failed = true;
      this.active = false;
    });
  }
  remove(part) {
    const index = this.items.indexOf(part);
    if (index < 0) return;
    this.items.splice(index,1);
    if (part.body) this.world.removeRigidBody(part.body);
    if (!this.items.length) {
      this.active = false;
      this.world?.free();
      this.world = null;
      this.elapsed = 0;
    }
  }
  setup(machine) {
    const { R } = this;
    this.world = new R.World({ x:0, y:-9810/scale, z:0 });
    this.world.timestep = step;
    this.moving = [];
    for (const { at, boxes } of this.supports) {
      const desc = at ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed();
      const pos = at ? at(machine) : [0,0,0];
      const body = this.world.createRigidBody(desc.setTranslation(...pos.map(v => v/scale)));
      if (at) this.moving.push({ at, body, pos });
      for (const [x,y,z,w,h,d] of boxes) {
        this.world.createCollider(R.ColliderDesc.cuboid(w/20,h/20,d/20)
          .setTranslation(x/scale,y/scale,z/scale).setFriction(.44).setRestitution(.12), body);
      }
    }
  }
  attach(part) {
    const { R, world } = this;
    const desc = R.RigidBodyDesc.dynamic().setCcdEnabled(true)
      .setTranslation(...part.position.map(v => v/scale)).setRotation(part.rotation)
      .setLinvel(...part.velocity.map(v => v/scale)).setAngvel(part.spin)
      .setLinearDamping(1.3).setAngularDamping(4.5);
    part.body = world.createRigidBody(desc);
    for (const shape of colliders(R, part.stock)) {
      world.createCollider(shape.setFriction(.42).setRestitution(.18), part.body);
    }
  }
  advance(machine, dt) {
    if (!this.items.length || !this.R) return;
    if (!this.world) this.setup(machine);
    for (const part of this.items) if (!part.body) this.attach(part);
    // Use a slowed clock, as for the spindle and swarf. Bound the catch-up
    // after tab suspension. A jog must still wake bodies on moving supports.
    this.elapsed += Math.min(.1, dt)*.57;
    const steps = Math.floor(this.elapsed / step);
    if (!steps) return;
    this.elapsed -= steps*step;
    for (const support of this.moving) support.goal = support.at(machine);
    for (let i = 1; i <= steps; i++) {
      for (const { body, pos, goal } of this.moving) {
        body.setNextKinematicTranslation(vector(pos.map((v,j) => v+(goal[j]-v)*i/steps)));
      }
      this.world.step();
    }
    for (const support of this.moving) support.pos = support.goal;
    this.active = false;
    for (const part of this.items) {
      const body = part.body;
      part.position = position(body.translation());
      part.rotation = { ...body.rotation() };
      part.velocity = position(body.linvel());
      part.spin = { ...body.angvel() };
      // Suppress persistent numerical rolling at low speed on flat surfaces.
      const slow = Math.hypot(...part.velocity) < 24 && Math.hypot(...Object.values(part.spin)) < 4;
      part.quiet = slow ? (part.quiet ?? 0) + steps*step : 0;
      if (part.quiet > .32) body.sleep();
      if (!body.isSleeping()) this.active = true;
      else {
        part.velocity = [0,0,0];
        part.spin = { x:0, y:0, z:0 };
        part.quiet = 0;
      }
    }
  }
}
