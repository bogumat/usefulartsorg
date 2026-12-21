// Rigid bodies use centimetres internally for small-part contact tolerances.
// Poses at the boundary of the workshop are in machine-local millimetres.
import { advanceBasic, intersectsBasic } from './basic-parts.js';
import { Bar } from '../materials/stock.js';
import { insetPolygon, winding } from '../processes/laser/kerf.js';
import { ShapeUtils, Vector2 } from '../rendering/three.js';

const scale = 10, step = 1/240;
const vector = ([x,y,z]) => ({ x: x/scale, y: y/scale, z: z/scale });
const position = ({ x,y,z }) => [x*scale, y*scale, z*scale];
const identity = () => ({ x:0, y:0, z:0, w:1 });

// Let the hand slide a piece along an obstruction without sticking to it.
// Keep normal contact forces and restore the resting grip on release.
function heldFriction(R, body, held) {
  for (let i=0; i<body.numColliders(); i++) {
    const shape = body.collider(i);
    shape.setFrictionCombineRule(held ? R.CoefficientCombineRule.Min : R.CoefficientCombineRule.Average);
    shape.setFriction(held ? .09 : .42);
  }
}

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
let engine, attempts = 0;
async function initialise() {
  // A failed module import can be cached for the lifetime of the document.
  // Request a fresh instance on retry. Node tests use the installed package.
  const url = typeof RAPIER_URL === 'string' ? RAPIER_URL : '@dimforge/rapier3d-compat';
  const retry = attempts++;
  const suffix = retry && typeof RAPIER_URL === 'string' ? '&retry=' + retry : '';
  const { default: R } = await import(url + suffix);
  try {
    await R.init();
  } catch (error) {
    throw new Error('WebAssembly failed to start', { cause: error });
  }
  return R;
}

function physics() {
  // Load once, when the first part is released. Keep successful loads shared.
  return engine ??= initialise().catch(error => {
    engine = undefined;
    throw error;
  });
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
            box = [stock.setup.x+(start+x)*dx/2-length/2,top/2,stock.setup.z+z*dz+depth/2-width/2,(x-start)*dx,top,depth];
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
  for (const { x, z, side } of stock.setup.clamps) {
    boxes.push([x,(height+16)/2,z,6,height+16,6], [x+side*18,height/2,z,13,height,14]);
    if (machine.secured) boxes.push([x,height+3.15,z,40,6.3,13], [x,height+9,z,12,6,12]);
  }
  return boxes;
}

// Match the inner kerf wall. A bounding box or a hull across a concavity
// would overlap the surrounding sheet as soon as the cutout was released.
function laserPrisms(R, points, height) {
  const inset = insetPolygon(points);
  const sign = winding(inset);
  const path = inset.slice(0,-1).map(([x,z]) => new Vector2(x/scale,z/scale));
  const prism = polygon => R.ColliderDesc.convexHull(new Float32Array(
    polygon.flatMap(({x,y:z}) => [x,0,z,x,height/scale,z])));
  const turn = (a,b,c) => (b.x-a.x)*(c.y-a.y) - (b.y-a.y)*(c.x-a.x);
  const n = path.length;
  if (path.every((a,i) => sign * turn(a,path[(i+1)%n],path[(i+2)%n]) >= -1e-10)) {
    if (n <= 96) return [prism(path)];
    // Rapier can merge the near-parallel sides of a finely sampled arc
    // until almost no mass remains. Pick extremes in evenly spaced
    // directions, retaining sharp corners and staying inside the profile.
    const extremes = new Set();
    for (let i=0; i<96; i++) {
      const a = 2*Math.PI*i/96, axis = new Vector2(Math.cos(a),Math.sin(a));
      extremes.add(path.reduce((p,q) => p.dot(axis) > q.dot(axis) ? p : q));
    }
    return [prism([...extremes])];
  }

  // Bound the solver cost for intricate imports. Keep the largest interior
  // triangles so the approximation never fills a cut-away notch.
  const faces = ShapeUtils.triangulateShape(path,[]).map(face => face.map(i => path[i]));
  if (faces.length > 64) faces.sort((a,b) => Math.abs(turn(...b)) - Math.abs(turn(...a)));
  return faces.slice(0,64).map(prism).filter(Boolean);
}

// Compound cylinders preserve changes of section and shift the mass centre
// towards the larger end. The display and picking use the full cut mesh.
function colliders(R, stock) {
  const { length, width, height } = stock.spec;
  if (stock.path) return stock.boxes.map(([x,y,z,w,h,d]) =>
    R.ColliderDesc.cuboid(w/20,h/20,d/20).setTranslation(x/scale,y/scale,z/scale));
  const outline = stock.laser?.disc && stock.laser.settings?.points;
  if (outline) return laserPrisms(R,outline,height);
  if (stock.bands) {
    // Approximate the fluted vase with stacked sections. Weight by wall
    // circumference rather than treating the hollow print as a solid.
    const half = height / (2*scale*stock.bands.length);
    return stock.bands.map((radius,i) => R.ColliderDesc.cylinder(half,radius/scale)
      .setTranslation(0,half*(2*i+1),0).setDensity(1/radius));
  }
  if (stock.laser) return [R.ColliderDesc.cuboid(length/20,height/20,width/20).setTranslation(0,height/20,0)];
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
  constructor(supports, loadPhysics = physics) {
    this.loadPhysics = loadPhysics;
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
  create(stock, position, rotation, spin = 0, onSpring = false) {
    const part = { id: this.nextId++, stock, position, rotation,
      velocity: [0,0,0], spin: { x:spin, y:0, z:0 } };
    if (onSpring) part.onSpring = true;
    this.add(part);
    return part.id;
  }
  followSheet(part, position, rotation, release) {
    Object.assign(part,{position,rotation});
    if (part.body) {
      part.body.setTranslation(vector(position),true);
      part.body.setRotation(rotation,true);
      if (release) part.body.setBodyType(this.R.RigidBodyType.Dynamic,true);
    }
    if (release) delete part.onSpring;
  }
  add(part) {
    this.items.push(part);
    this.nextId = Math.max(this.nextId,part.id+1);
    this.active = true;
    if (!this.ready) this.retryPhysics();
  }
  retryPhysics() {
    if (this.loading || this.R) return this.ready;
    this.loading = true;
    // Recover once from a transient startup failure without a reload.
    // Further attempts are explicit so a persistent failure can't loop.
    let pending = this.loadPhysics();
    if (!this.ready) pending = pending.catch(() => this.loadPhysics());
    // A retry keeps the current poses and grip. The next full step creates
    // dynamic bodies from the latest positions, even for a sleeping piece.
    this.ready = pending.then(R => {
      this.R = R;
      this.failed = false;
      this.failure = null;
    }).catch(error => {
      this.failed = true;
      this.failure = error;
    }).finally(() => {
      this.loading = false;
      this.active = this.items.length > 0;
    });
    return this.ready;
  }
  remove(part) {
    const index = this.items.indexOf(part);
    if (index < 0) return;
    if (this.grip?.part === part) this.drop();
    this.items.splice(index,1);
    if (part.body) this.world.removeRigidBody(part.body);
    // Removing the bottom of a stack can wake its neighbours in either mode.
    this.active = true;
    if (!this.items.length) {
      this.active = false;
      this.world?.free();
      this.world = null;
      this.scene = null;
      this.table = null;
      this.elapsed = 0;
    }
  }
  intersectsBox(part, centre, size, margin = 0) {
    if (this.failed) return intersectsBasic(part, centre, size, margin);
    const { body } = part;
    if (!body) return false;
    const box = new this.R.Cuboid(...size.map(d => (d/2+margin)/scale));
    const pos = vector(centre), rot = identity();
    for (let i=0; i<body.numColliders(); i++) {
      if (body.collider(i).intersectsShape(box,pos,rot)) return true;
    }
    return false;
  }
  // A kinematic bed and toolhead both have infinite mass in the solver.
  // Cast a rising load against the gantry or an obstruction below against
  // the descending bed. Horizontal head moves still push and tip loose parts.
  verticalClearance({ body }, distance, rising) {
    const obstacle = collider => {
      const axis = collider.parent()?.userData?.axis;
      return rising ? axis === 'X' || axis === 'Y' : axis === 'Z';
    };
    for (let i=0; i<body.numColliders(); i++) {
      const c = body.collider(i);
      const hit = this.world.castShape(c.translation(),c.rotation(),{x:0,y:1,z:0},c.shape,
        distance/scale,true,this.R.QueryFilterFlags.ONLY_KINEMATIC,undefined,undefined,undefined,obstacle);
      if (hit) distance = Math.min(distance,hit.toi*scale);
    }
    return distance;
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
    }
    // A smooth contact surface can replace detailed decorative meshes in
    // the scene. Ordinary fallback supports must not duplicate CAD contacts.
    for (const { at, boxes, table, enabled, axis, replaceMesh } of this.supports) {
      if (this.scene && !replaceMesh) continue;
      const desc = at ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed();
      const pos = at ? at(machine) : [0,0,0];
      const body = this.world.createRigidBody(desc.setTranslation(...pos.map(v => v/scale)));
      if (axis) body.userData = { axis };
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
    if (table.stock === stock && table.secured === secured && table.placement === stock?.setup.revision &&
        (table.revision === stock?.revision || machine.canCut)) return;
    for (const shape of table.shapes) world.removeCollider(shape, true);
    table.stock = stock;
    table.secured = secured;
    table.placement = stock?.setup.revision;
    table.revision = stock?.revision;
    table.shapes = workholding(machine).map(([x,y,z,w,h,d]) =>
      world.createCollider(R.ColliderDesc.cuboid(w/20,h/20,d/20)
        .setTranslation(x/scale,y/scale,z/scale).setFriction(.44), table.body));
  }
  attach(part) {
    const { R, world } = this;
    // Continuous sweeps of every strip against the CAD triangles stall
    // on wide prints. Substep these compound bodies instead (see advance).
    const desc = R.RigidBodyDesc.dynamic().setCcdEnabled(!part.stock.path)
      .setTranslation(...part.position.map(v => v/scale)).setRotation(part.rotation)
      .setLinvel(...part.velocity.map(v => v/scale)).setAngvel(part.spin)
      .setLinearDamping(1.3).setAngularDamping(4.5);
    part.body = world.createRigidBody(desc);
    if (part.onSpring) part.body.setBodyType(R.RigidBodyType.KinematicPositionBased,true);
    for (const shape of colliders(R, part.stock)) {
      world.createCollider(shape.setFriction(.42).setRestitution(.06), part.body);
    }
  }
  // Coordinates at this boundary are millimetres. Retain the actual local
  // point hit on the mesh, including the off-centre origin of a turned bar.
  grab(part, local, target, lift = 0, floor) {
    if (this.grip?.finishing) this.drop();
    if (this.grip || !this.items.includes(part)) return false;
    this.grip = { part, local: vector(local), start: vector(target),
      target: vector([target[0], target[1] + lift, target[2]]), lift, floor, age: 0 };
    this.active = true;
    part.quiet = 0;
    return true;
  }
  moveGrip(target) {
    // A fast pointer can report hundreds of positions between renders.
    // Steer towards its latest position on the physics clock.
    if (this.grip) this.grip.target = vector(target);
  }
  drop(finish = false) {
    const grip = this.grip;
    if (!grip) return;
    // A quick swipe can end during pickup, even before the first render.
    // Finish that short gesture over real frames. Never replay a long drag
    // or build up force against a wall after the pointer has stopped.
    if (finish && grip.age < .12) {
      // The first drag can finish while the engine is still downloading.
      const p = grip.part.body ? attachment(grip.part.body,grip.local) : grip.start;
      const distance = Math.hypot(grip.target.x-p.x,grip.target.z-p.z);
      if (distance > 2 || (!grip.hand && distance > 0)) {
        grip.finishing = Math.min(.48,.11+distance/105);
        return;
      }
    }
    this.grip = null;
    if (grip.hand) {
      // A controlled set-down. Do not convert the automatic pickup motion
      // or tension against an obstacle into a throw on pointer release.
      this.world.removeRigidBody(grip.hand);
      const { body } = grip.part;
      heldFriction(this.R,body,false);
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
  pull(dt = step) {
    const { grip, R, world } = this;
    const { body } = grip.part;
    grip.age += dt;
    if (!grip.hand) {
      const start = attachment(body, grip.local);
      if (grip.lift) grip.above = { ...start, y: start.y + grip.lift/scale };
      grip.hand = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(start.x,start.y,start.z));
      // A freely pivoting spring reacts at the picked point. The same
      // response time for a chip or a large cutout requires scaling by mass.
      const mass = body.mass();
      const spring = R.JointData.spring(0, mass*22500, mass*250, vector([0,0,0]), grip.local);
      world.createImpulseJoint(spring, grip.hand, body, true);
      heldFriction(R,body,true);
      body.setLinearDamping(8);
      // A centred pickup resists tipping from lateral acceleration. The
      // longer the lever arm, the freer the piece is to swing and turn.
      const centre = body.localCom(), { length, width, diameter } = grip.part.stock.spec;
      const offset = scale*Math.hypot((grip.local.x-centre.x)/length,(grip.local.z-centre.z)/(width ?? diameter));
      grip.damping = 38 + 170*Math.max(0,1-offset*4);
      body.setAngularDamping(grip.above ? 700 : grip.damping);
    }
    const hand = grip.hand.translation(), point = attachment(body, grip.local);
    // Let an inset part clear its pocket first. A trapped part must still
    // respond to sideways pulls if it cannot rise vertically.
    if (grip.above) {
      if (point.y > grip.above.y-.2 || grip.age > .10) {
        grip.above = null;
        body.setAngularDamping(grip.damping);
      }
    }
    const goal = grip.above ?? grip.target;
    // Keep the load high until the hand itself has cleared the edge,
    // even if the cursor is already on the bench.
    const floor = !grip.above && grip.floor ? grip.floor(point.x*scale,point.z*scale)/scale : -Infinity;
    // Limit both the spring extension and hand speed. A cursor crossing a
    // solid obstacle cannot store an arbitrarily large launch impulse.
    const x = goal.x-point.x, y = Math.max(goal.y,floor)-point.y, z = goal.z-point.z;
    if (grip.finishing) {
      grip.finishing -= dt;
      if (grip.finishing <= 0 || (!grip.above && Math.hypot(x,y,z) < .65)) return this.drop();
    }
    const reach = Math.min(1, 1.4/Math.hypot(x,y,z));
    const dx = point.x+reach*x-hand.x, dy = point.y+reach*y-hand.y, dz = point.z+reach*z-hand.z;
    const t = Math.min(1-Math.exp(-95*dt), (grip.above ? 65 : 120)*dt/Math.hypot(dx,dy,dz));
    grip.hand.setNextKinematicTranslation({ x:hand.x+dx*t, y:hand.y+dy*t, z:hand.z+dz*t });
  }
  advance(machine, dt, travel) {
    if (!this.items.length) return;
    if (this.failed) {
      // The printer handles jogs itself when full contacts aren't available.
      advanceBasic(this, machine, dt);
      return;
    }
    if (!this.R) return;
    if (!this.world) this.setup(machine);
    this.updateTable(machine);
    // Follow the pointer in real time, independently of program playback.
    this.elapsed += this.grip || travel ? Math.min(1/30,dt) : Math.min(.1,dt)*.57;
    const steps = Math.floor(this.elapsed / step);
    this.elapsed -= steps*step;
    if (!steps) return;
    travel?.(steps*step);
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
      let divisions = 1;
      for (const part of this.items) {
        if (!part.stock.path || !part.body) continue;
        const v = part.body.linvel();
        const speed = Math.max(this.grip?.part === part ? 120 : 0, Math.hypot(v.x,v.y,v.z));
        // A single interrupted bead can be just 0.2 mm thick. Crossing
        // its full thickness in one step lets it pass through the PEI face.
        const span = Math.max(.1, Math.min(3,part.stock.spec.height*.65));
        divisions = Math.max(divisions, Math.min(32,Math.ceil(speed*scale*step/span)));
      }
      this.world.timestep = step/divisions;
      for (let sub=1; sub<=divisions; sub++) {
        const t = (i-1+sub/divisions)/steps;
        this.scene?.step(t);
        for (const { body, pos, goal } of this.moving) {
          body.setNextKinematicTranslation(vector(pos.map((v,j) => v+(goal[j]-v)*t)));
        }
        if (this.grip?.part.body && !this.grip.part.onSpring) this.pull(step/divisions);
        this.world.step();
      }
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
      part.quiet = slow && !travel ? (part.quiet ?? 0) + steps*step : 0;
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
