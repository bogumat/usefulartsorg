// Rigid bodies use centimetres internally for small-part contact tolerances.
// Poses at the boundary of the workshop are in machine-local millimetres.
import { Bar } from './stock.js';

const scale = 10, step = 1/240;
const vector = ([x,y,z]) => ({ x: x/scale, y: y/scale, z: z/scale });
const position = ({ x,y,z }) => [x*scale, y*scale, z*scale];
const identity = () => ({ x:0, y:0, z:0, w:1 });

// Swarf is much lighter than a machined part. Push individual curls out
// of its swept volume without turning a pile of chips into a rigid wall.
function displaceChips(chips, part) {
  const { body, stock } = part;
  if (!body || body.isSleeping()) return;
  const { length, width, height, diameter } = stock.spec;
  const range = (Math.hypot(length,width ?? diameter,height ?? diameter)/2+3)/scale;
  const c = body.worldCom(), v = body.linvel();
  for (const chip of chips.particles) {
    const x = chip.x/scale, y = chip.y/scale, z = chip.z/scale;
    if (Math.abs(x-c.x)>range || Math.abs(y-c.y)>range || Math.abs(z-c.z)>range) continue;
    for (let i=0; i<body.numColliders(); i++) {
      const hit = body.collider(i).projectPoint({x,y,z},false);
      if (!hit) continue;
      const p = hit.point, a = x-p.x, b = y-p.y, d = z-p.z;
      const distance = Math.hypot(a,b,d), radius = chip.size/scale;
      if (!distance || (!hit.isInside && distance >= radius)) continue;
      const k = (hit.isInside ? -1 : 1)*(radius+.002)/distance;
      chip.x = (p.x+a*k)*scale;
      chip.y = (p.y+b*k)*scale;
      chip.z = (p.z+d*k)*scale;
      if (chip.support != null) chips.airborne++;
      chip.support = null;
      chip.vx = v.x*scale*.4;
      chip.vy = Math.max(0,v.y*scale*.4);
      chip.vz = v.z*scale*.4;
      chips.revision++;
      break;
    }
  }
}
// Rotate a body-local attachment by the current quaternion, then translate
// it into the physics world. The body origin need not be its mass centre.
function attachment(body, p) {
  const { x,y,z,w } = body.rotation(), t = body.translation();
  const a = 2*(y*p.z-z*p.y), b = 2*(z*p.x-x*p.z), c = 2*(x*p.y-y*p.x);
  return {
    x: t.x+p.x+w*a+y*c-z*b,
    y: t.y+p.y+w*b+z*a-x*c,
    z: t.z+p.z+w*c+x*b-y*a,
  };
}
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
      [0, -8, 0, 4000, 16, 4000],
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

export function millSupports([x,y,z], clearance) {
  return [
    { boxes: [
      [0,-8,0,4000,16,4000], [0,22,0,94,44,304], [0,110,-109,50,132,75],
      [0,280,-76,47,208,43], [-151,13,166,130,26,42],
    ] },
    { at: m => [x-m.axes.X.position,y,z+m.axes.Y.position], boxes: [[0,-15,0,330,30,70]], table: true },
    { at: m => [x, y + m.axes.Z.position + clearance, z], boxes: [[0,51,0,28,40,28], [0,90,-15,73,46,85]] },
    { at: m => m.spec.cnc.controller.position, enabled: m => m.cnc,
      boxes: [[0,20,0,201,40,115], [0,55,-43,201,65,76]] },
  ];
}

export const bedOrigin = m => [0,316-m.axes.Z.position,15];
export function printerSupports() {
  return [
    { boxes: [
      [0,-8,0,4000,16,4000], [0,18,0,382,36,382], [0,229,-176,382,390,36],
      [0,428,0,386,56,390],
      ...[-1,1].flatMap(s => [[s*175,217,174,34,370,39], [s*151,171,149,15,283,15]]),
    ] },
    { at: bedOrigin, bed: true, boxes: [[0,-10,0,261,20,261]] },
    { at: m => [m.axes.X.position-128,316,143-m.axes.Y.position-m.overtravel],
      boxes: [[0,48,0,75,89,73]] },
  ];
}

// Sample the surviving perimeter rather than the rectangular heightfield
// bounds. This leaves room for a circular cutout to turn inside its kerf.
function milledHull(R, stock) {
  const { nx, nz, dx, dz, spec, field } = stock;
  const points = [];
  const radius = spec.length/2;
  let round = Math.abs(spec.length - spec.width) < .6, rectangular = true;
  for (let z = 0; z <= nz; z++) {
    for (const side of [1,-1]) {
      for (let x = side === 1 ? 0 : nx; x >= 0 && x <= nx; x += side) {
        const top = field[z*(nx+1)+x], bottom = stock.bottom(x,z);
        if (top <= bottom) continue;
        const px = (x*dx-spec.length/2)/scale, pz = (z*dz-spec.width/2)/scale;
        if (Math.abs(Math.hypot(px,pz)*scale-radius) > .8) round = false;
        if (Math.abs(px)*scale < radius-dx*1.1) rectangular = false;
        points.push(px,bottom/scale,pz, px,top/scale,pz);
        break;
      }
    }
  }
  if (rectangular) return null;
  if (round && points.length) {
    const half = spec.height/(2*scale);
    return R.ColliderDesc.cylinder(half, radius/scale).setTranslation(0,half,0);
  }
  return points.length >= 12 && R.ColliderDesc.convexHull(new Float32Array(points));
}

// Coalesce strips of remaining stock into boxes, leaving through-cuts open.
// These contacts travel with the table, just like the four step clamps.
function workholding(machine) {
  const { stock } = machine;
  if (!stock) return [];
  const { spec: { length, width, height }, field, nx, nz, dx, dz } = stock;
  const boxes = [];
  const stride = nx+1, sx = Math.max(1,Math.round(1/dx)), sz = Math.max(1,Math.round(1/dz));
  let previous = new Map();
  for (let z=0; z<nz; z+=sz) {
    const row = Math.min(nz, z+Math.floor(sz/2)), depth = Math.min(nz-z,sz)*dz;
    const current = new Map();
    let start = 0, top = 0;
    for (let x=0; ; x=Math.min(nx,x+sx)) {
      const col = Math.min(nx,x+Math.floor(sx/2));
      const h = field[row*stride+col];
      const next = x === nx || h <= stock.bottom(col,row) ? 0 : Math.round(h*2)/2;
      if (next !== top) {
        if (top) {
          const key = start+'/'+x+'/'+top;
          let box = previous.get(key);
          if (box) {
            box[2] += depth/2;
            box[5] += depth;
          } else {
            box = [(start+x)*dx/2-length/2,top/2,z*dz+depth/2-width/2,(x-start)*dx,top,depth];
            boxes.push(box);
          }
          current.set(key, box);
        }
        top = next;
        start = x;
      }
      if (x === nx) break;
    }
    previous = current;
  }
  for (const side of [-1,1]) for (const z of [-19.05,19.05]) {
    const x = side*(length/2+12);
    boxes.push([x,(height+16)/2,z,6,height+16,6], [x+side*18,height/2,z,13,height,14]);
    if (machine.secured) boxes.push([x,height+3.15,z,40,6.3,13], [x,height+9,z,12,6,12]);
  }
  return boxes;
}

// Compound cylinders preserve changes of section and shift the mass centre
// towards the larger end. The display and picking use the full cut mesh.
function colliders(R, stock) {
  const { length, width, height } = stock.spec;
  if (stock.bands) {
    // Approximate the fluted vase with stacked sections. Weight by wall
    // circumference rather than treating the hollow print as a solid.
    const half = height / (2*scale*stock.bands.length);
    return stock.bands.map((radius,i) => R.ColliderDesc.cylinder(half,radius/scale)
      .setTranslation(0,half*(2*i+1),0).setDensity(1/radius));
  }
  if (!(stock instanceof Bar)) {
    return [milledHull(R, stock) || R.ColliderDesc.cuboid(length/20, height/20, width/20).setTranslation(0,height/20,0)];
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
    const position = offset.map((v,i) => origin[i]+v);
    // Exact coplanar cylinder/box contact can give the solver a zero
    // normal. Start a cutout 40 microns clear and let gravity seat it.
    if (!(stock instanceof Bar)) position[1] += .04;
    return this.create(stock, position, identity(), stock instanceof Bar ? -machine.drive.visualSpeed : 0);
  }
  create(stock, position, rotation, spin = 0) {
    const part = { id: this.nextId++, stock, position, rotation,
      velocity: [0,0,0], spin: { x:spin, y:0, z:0 } };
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
      this.grip = null;
      this.active = false;
    });
  }
  remove(part) {
    const index = this.items.indexOf(part);
    if (index < 0) return;
    if (this.grip?.part === part) this.drop();
    this.items.splice(index,1);
    if (part.body) this.world.removeRigidBody(part.body);
    if (!this.items.length) {
      this.active = false;
      this.world?.free();
      this.world = null;
      this.scene = null;
      this.table = null;
      this.elapsed = 0;
    }
  }
  setup(machine) {
    const { R } = this;
    this.world = new R.World({ x:0, y:-9810/scale, z:0 });
    this.world.timestep = step;
    this.world.numSolverIterations = 8;
    this.moving = [];
    if (this.createScene) {
      this.scene = this.createScene();
      const floor = R.ColliderDesc.cuboid(200,.8,200).setTranslation(0,-.8,0);
      this.world.createCollider(floor.setFriction(.48));
      return;
    }
    for (const { at, boxes, table, enabled } of this.supports) {
      const desc = at ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed();
      const pos = at ? at(machine) : [0,0,0];
      const body = this.world.createRigidBody(desc.setTranslation(...pos.map(v => v/scale)));
      if (at) this.moving.push({ at, body, pos, enabled });
      if (table) this.table = { body, shapes: [] };
      for (const [x,y,z,w,h,d] of boxes) {
        this.world.createCollider(R.ColliderDesc.cuboid(w/20,h/20,d/20)
          .setTranslation(x/scale,y/scale,z/scale).setFriction(.44).setRestitution(.04), body);
      }
    }
  }
  updateTable(machine) {
    const { table, R, world } = this;
    if (!table) return;
    const { stock, secured } = machine;
    if (table.stock === stock && table.secured === secured &&
        (table.revision === stock?.revision || machine.canCut)) return;
    for (const shape of table.shapes) world.removeCollider(shape, true);
    table.stock = stock;
    table.secured = secured;
    table.revision = stock?.revision;
    table.shapes = workholding(machine).map(([x,y,z,w,h,d]) =>
      world.createCollider(R.ColliderDesc.cuboid(w/20,h/20,d/20)
        .setTranslation(x/scale,y/scale,z/scale).setFriction(.44), table.body));
  }
  attach(part) {
    const { R, world } = this;
    const desc = R.RigidBodyDesc.dynamic().setCcdEnabled(true)
      .setTranslation(...part.position.map(v => v/scale)).setRotation(part.rotation)
      .setLinvel(...part.velocity.map(v => v/scale)).setAngvel(part.spin)
      .setLinearDamping(1.3).setAngularDamping(4.5);
    part.body = world.createRigidBody(desc);
    for (const shape of colliders(R, part.stock)) {
      world.createCollider(shape.setFriction(.42).setRestitution(.06), part.body);
    }
  }
  // Coordinates at this boundary are millimetres. Retain the actual local
  // point hit on the mesh, including the off-centre origin of a turned bar.
  grab(part, local, target, lift = 0) {
    if (this.grip || this.failed || !this.items.includes(part)) return false;
    this.grip = { part, local: vector(local), target:[target[0],target[1]+lift,target[2]], lift };
    this.active = true;
    part.quiet = 0;
    return true;
  }
  moveGrip(target) {
    const grip = this.grip;
    if (!grip) return;
    const travel = Math.hypot(...target.map((v,i) => v-grip.target[i]));
    // Pointer events may be coalesced into a single frame. Retain their
    // path and allow enough small collision steps for a brisk pull.
    grip.path ??= [];
    const ticks = Math.ceil(travel / 4);
    if (ticks) grip.path.push({ from:grip.target, to:target, ticks, i:0 });
    grip.target = target;
  }
  drop() {
    const grip = this.grip;
    if (!grip) return;
    this.grip = null;
    if (grip.hand) {
      // A controlled set-down. Do not convert the automatic pickup motion
      // or tension against an obstacle into a throw on pointer release.
      this.world.removeRigidBody(grip.hand);
      const { body } = grip.part;
      const v = body.linvel(), w = body.angvel();
      const slide = Math.min(1, 9 / Math.hypot(v.x, v.z));
      const spin = Math.min(1, 3 / Math.hypot(w.x, w.y, w.z));
      body.setLinvel({ x:v.x*slide, y:Math.max(-15,Math.min(0,v.y)), z:v.z*slide },true);
      body.setAngvel({ x:w.x*spin, y:w.y*spin, z:w.z*spin },true);
      body.setLinearDamping(1.3);
      body.setAngularDamping(4.5);
      body.wakeUp();
    }
    this.active = true;
  }
  pull() {
    const { grip, R, world } = this;
    const { body } = grip.part;
    if (!grip.hand) {
      const start = attachment(body, grip.local);
      if (grip.lift) grip.above = { ...start, y: start.y + grip.lift/scale };
      grip.hand = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(start.x,start.y,start.z));
      // A freely pivoting spring reacts at the picked point. The same
      // response time for a chip or a large cutout requires scaling by mass.
      const mass = body.mass();
      const spring = R.JointData.spring(0, mass*22500, mass*250, vector([0,0,0]), grip.local);
      world.createImpulseJoint(spring, grip.hand, body, true);
      body.setLinearDamping(8);
      // A centred pickup resists tipping from lateral acceleration. The
      // longer the lever arm, the freer the piece is to swing and turn.
      const centre = body.localCom(), { length, width, diameter } = grip.part.stock.spec;
      const offset = scale*Math.hypot((grip.local.x-centre.x)/length,(grip.local.z-centre.z)/(width ?? diameter));
      body.setAngularDamping(28 + 180*Math.max(0,1-offset*4));
    }
    const hand = grip.hand.translation(), point = attachment(body, grip.local);
    // Let an inset part clear its pocket first. A trapped part must still
    // respond to sideways pulls if it cannot rise vertically.
    if (grip.above) {
      grip.time = (grip.time ?? 0) + step;
      if (point.y > grip.above.y-.2 || grip.time > .065) grip.above = null;
    }
    const segment = grip.path?.[0];
    let goal = grip.above;
    if (!goal && segment) {
      const t = ++segment.i/segment.ticks;
      goal = vector(segment.from.map((v,i) => v + t*(segment.to[i]-v)));
      if (t === 1) grip.path.shift();
    }
    goal ??= vector(grip.target);
    // Limit both the spring extension and hand speed. A cursor crossing a
    // solid obstacle cannot store an arbitrarily large launch impulse.
    const x = goal.x-point.x, y = goal.y-point.y, z = goal.z-point.z;
    const reach = Math.min(1, 1.4/Math.hypot(x,y,z));
    const dx = point.x+reach*x-hand.x, dy = point.y+reach*y-hand.y, dz = point.z+reach*z-hand.z;
    const t = Math.min(.45, 150*step/Math.hypot(dx,dy,dz));
    grip.hand.setNextKinematicTranslation({ x:hand.x+dx*t, y:hand.y+dy*t, z:hand.z+dz*t });
  }
  advance(machine, dt) {
    if (!this.items.length || !this.R) return;
    if (!this.world) this.setup(machine);
    this.updateTable(machine);
    // Follow the pointer in real time, independently of program playback.
    this.elapsed += Math.min(.1, dt)*(this.grip ? 1 : .57);
    const elapsed = Math.floor(this.elapsed / step);
    this.elapsed -= elapsed*step;
    const path = this.grip?.path;
    const travel = path?.reduce((n,s) => n+s.ticks-s.i,0) ?? 0;
    const steps = Math.max(elapsed,Math.min(120,travel));
    if (!steps) return;
    for (const support of this.moving) {
      support.goal = support.at(machine);
      if (support.enabled && support.body.isEnabled() !== support.enabled(machine))
        support.body.setEnabled(support.enabled(machine));
    }
    // A newly separated piece is already in the final table frame. Do
    // not sweep the previous frame's fixtures through it on a fast cut.
    const pending = this.items.filter(part => !part.body);
    const moving = this.scene?.sync(steps*step) || this.moving.some(s => s.goal.some((v,i) => v !== s.pos[i]));
    if (!moving) for (const part of pending) this.attach(part);
    for (let i = 1; i <= steps; i++) {
      this.scene?.step(i/steps);
      for (const { body, pos, goal } of this.moving) {
        body.setNextKinematicTranslation(vector(pos.map((v,j) => v+(goal[j]-v)*i/steps)));
      }
      if (this.grip?.part.body) this.pull();
      this.world.step();
      if (machine.chips?.count && (i === steps || (this.grip && i%2 === 0)))
        for (const part of this.items) displaceChips(machine.chips,part);
    }
    for (const support of this.moving) support.pos = support.goal;
    if (moving) for (const part of pending) this.attach(part);
    this.active = false;
    for (const part of this.items) {
      const body = part.body;
      part.position = position(body.translation());
      part.rotation = { ...body.rotation() };
      part.velocity = position(body.linvel());
      part.spin = { ...body.angvel() };
      if (part === this.grip?.part) {
        this.active = true;
        continue;
      }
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
