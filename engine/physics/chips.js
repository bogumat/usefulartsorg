import { clamp, tau } from '../mechanics/mechanics.js';

// Distances in mm, velocities in mm/s, in the stationary machine frame.
// These are representative fragments, not one particle per tooth engagement.
const gravity = 9810, maxStep = 1/240;
const surfaces = {
  Brass:     { curl: .70, drag: 1.9, bounce: .30 },
  Copper:    { curl: 1.65, drag: 2.1, bounce: .19 },
  Aluminium: { curl: 1.36, drag: 2.6, bounce: .26 },
  Acetal:    { curl: 2.05, drag: 3.7, bounce: .36 },
};

function plate(x, y, z, width, depth, height) {
  return { x, y, z, width, depth, height };
}
function top(surface, x, z) {
  const u = x - surface.x, v = z - surface.z;
  if (Math.abs(u)*2 > surface.width || Math.abs(v)*2 > surface.depth) return -Infinity;
  return surface.y + (surface.height ? surface.height(u, v) : 0);
}

// The mill ejects chips tangentially from the engaged side of the flute.
export function millChips([cx, cy, cz]) {
  return {
    workSurface: 0,
    capacity: 640, volume: 2.2, radius: 1.26, turns: [.35, .66, 1.05], width: .73,
    launch(p, hit, { tool, drive }, random) {
      const { point, height } = hit;
      const dx = hit.x - point.x, dz = hit.z - point.z;
      const depth = Math.max(0, height - point.y), r = tool.radius;
      const edge = tool.shape === 'vee' ? Math.min(depth,r)
        : tool.shape === 'ball' && depth < r ? Math.sqrt(depth*(2*r-depth)) : r;
      const a = Math.hypot(dx,dz) > .15 ? Math.atan2(dz,dx) + (random()-.5)*3.5 : random()*tau;
      const x = Math.cos(a), z = Math.sin(a);
      // A large manual jump can sweep a whole slot in one frame.
      const offset = Math.max(0, 1 - r / Math.max(.001, Math.hypot(dx,dz)));
      p.x = cx + dx*offset + (edge+.3)*x;
      p.y = cy + height + p.size;
      p.z = cz + dz*offset + (edge+.3)*z;
      const speed = clamp(edge*tau*drive.rpm/60, 80, 920);
      const tangent = speed*(.28 + random()*.95), outward = speed*(.08 + random()*.57);
      p.vx = x*outward - z*tangent;
      p.vz = z*outward + x*tangent;
      p.vy = (85 + speed*.74)*(.37 + random()*1.12);
    },
    supports({ axes, stock, fixture }) {
      const { spec, field, nx, dx, dz } = stock;
      const x = cx - axes.X.position, z = cz + axes.Y.position;
      const planes = [
        plate(x+stock.setup.x,cy,z+stock.setup.z,spec.length,spec.width, (u,v) => {
          const col = Math.round((u+spec.length/2)/dx), row = Math.round((v+spec.width/2)/dz);
          const height = field[row*(nx+1) + col];
          return height - stock.bottom(col,row) > 1e-6 ? height : -Infinity;
        }),
        plate(x,cy,z,330,70),
        plate(0,44,0,94,304),
      ];
      for (const stud of stock.setup.clamps) {
        planes.push(plate(x + stud.x, cy+spec.height+6.3, z+stud.z, fixture.value ? 0 : 39, 12));
      }
      return planes;
    },
  };
}

// On the lathe the cutting edge stays on the near side of the spinning
// bar. The shaving flows across the rake face, away from the stock.
export function latheChips([cx, cy, cz]) {
  return {
    capacity: 420, volume: 15, radius: 1.47, turns: [.55, 1.15, 1.94], width: .85,
    launch(p, hit, { drive, tool }, random) {
      const radius = Math.min(hit.height, hit.point.y + .5);
      p.x = cx + hit.x + (hit.drill ? p.size : (random()-.5)*Math.min(1.5, tool.radius));
      p.y = cy + p.size;
      p.z = cz + radius + .45;
      const speed = clamp(radius*tau*drive.rpm/60, 150, 2200);
      const angle = (random()-.46)*(tool.shape === 'groove' ? 2.1 : 2.96);
      const flow = (95 + speed*.31)*(.34 + random()*.94);
      p.vx = flow*(hit.drill ? .25 + random()*.75 : Math.sin(angle));
      p.vz = flow*Math.cos(angle);
      p.vy = (155 + speed*.36)*(.5 + random()*.93);
    },
    supports({ axes }) {
      const x = -22 + axes.Z.position, z = cz + axes.X.position;
      return [
        plate(x-11.5,98.56,z+31,19.7,26.8),
        plate(x,71.6,z+15.5,48,65),
        plate(x,59.98,37,34,138),
        plate(x,49.92,30,69,69),
        plate(4.5,41,4,349,12.6),
        plate(4.5,41,56,349,12.6),
      ];
    },
  };
}

export class ChipCloud {
  constructor(profile) {
    this.profile = profile;
    this.particles = [];
    this.revision = 0;
    this.seed = 98731;
    this.random = () => (this.seed = (Math.imul(this.seed,1664525)+1013904223) >>> 0) / 4294967296;
  }
  get count() { return this.particles.length; }
  clear() {
    this.particles.length = 0;
    this.airborne = 0;
    this.revision++;
  }
  clearWorkSurface() {
    const { workSurface } = this.profile;
    if (workSurface == null) return;
    this.particles = this.particles.filter(p => p.support !== workSurface);
    this.revision++;
  }
  undo(volume) {
    this.particles = this.particles.filter(p => p.removed <= volume);
    this.airborne = this.particles.filter(p => p.support == null).length;
    this.revision++;
  }
  emit(hit, model) {
    const { profile, random } = this;
    const { volume, spec } = model.stock;
    const { curl } = surfaces[spec.material];
    // Count volume thresholds crossed, so slow feeds and fast frames still
    // produce the same amount of swarf. Bound a single instantaneous plunge.
    const quantum = profile.volume * Math.sqrt(curl);
    const count = Math.min(40, Math.ceil(volume/quantum) - Math.ceil((volume-hit.volume)/quantum));
    for (let i=0; i<count; i++) {
      const variant = Math.floor(random()*3);
      const size = profile.radius*(.58 + random()*.79);
      const p = { variant, size, removed: volume, age: 0, phase: random(),
        tilt: random()*tau, yaw: random()*tau, roll: random()*tau,
        spin: (random()-.5)*175, tint: .48+random()*.72, collisions: 0 };
      profile.launch(p, hit, model, random);
      this.particles.push(p);
    }
    if (this.count > profile.capacity) this.particles.splice(0, this.count-profile.capacity);
    if (count) this.revision++;
  }
  advance(model, dt) {
    if (!this.count) return;
    const planes = this.profile.supports(model);
    if (this.tray) planes.push(plate(0,0,3,446,282));
    const props = surfaces[model.stock.spec.material];
    let write = 0, active = 0, changed = false;
    for (const p of this.particles) {
      if (p.support != null) {
        // Settled chips ride the slide they landed on, never the spindle.
        const support = planes[p.support];
        if (support) {
          const x = support.x + p.u, z = support.z + p.v;
          if (p.x !== x || p.z !== z) changed = true;
          p.x = x; p.z = z;
          if (Math.abs(top(support,x,z) + p.clearance - p.y) < .05) {
            this.particles[write++] = p;
            continue;
          }
        }
        p.support = null;
        p.vx = p.vy = p.vz = 0;
      }
      changed = true;
      // Slightly slow the chip animation to keep short flights visible with
      // the slowed spindle. Stagger births within each rendered frame.
      const time = Math.min(dt, 1)*.57 * (p.age ? 1 : p.phase);
      const steps = Math.ceil(time / maxStep);
      for (let i=0; i<steps && p.support == null; i++) this.step(p, time/steps, planes, props);
      if (p.y < -40 || (p.support == null && p.age > 1.3)) continue;
      if (p.support == null) active++;
      this.particles[write++] = p;
    }
    this.particles.length = write;
    this.airborne = active;
    if (changed) this.revision++;
  }
  step(p, dt, planes, { drag, bounce, curl }) {
    const oldY = p.y, damping = 1/(1+drag*dt);
    p.age += dt;
    p.vx *= damping;
    p.vz *= damping;
    p.vy = (p.vy - gravity*dt)*damping;
    p.x += p.vx*dt; p.y += p.vy*dt; p.z += p.vz*dt;
    p.tilt += p.spin*dt;
    p.roll += p.spin*dt*.67;
    p.yaw += p.spin*dt*.37;
    if (p.vy >= 0) return;
    let index, highest = -Infinity;
    for (let i=0; i<planes.length; i++) {
      const y = top(planes[i],p.x,p.z) + p.size;
      if (y <= oldY + .05 && y >= p.y && y > highest) { highest = y; index = i; }
    }
    if (index === undefined) return;
    p.y = highest;
    p.vy *= -bounce;
    p.vx *= .57; p.vz *= .57;
    p.spin *= -.45;
    if (++p.collisions < 3 && p.vy > 44) return;
    p.support = index;
    p.u = p.x - planes[index].x;
    p.v = p.z - planes[index].z;
    const span = this.profile.turns[p.variant]*curl;
    const flat = span < 1 && this.random() < .64;
    p.tilt = flat ? Math.PI/2 : 0;
    p.roll = flat ? p.roll : (this.random()-.5)*.56;
    p.clearance = p.size*(flat ? this.profile.width*(1 + span*1.28)/2 : 1.04);
    p.y += p.clearance - p.size;
  }
  turns(material, variant) { return this.profile.turns[variant]*surfaces[material].curl; }
}
