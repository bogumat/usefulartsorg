import { clamp } from '../../mechanics/mechanics.js';

// World coordinates in mm. The waste falls through the open throat onto
// the 45° deflector, then travels freely beyond the rear panel.
export const purge = { x: -75, z: -136, tip: 316, radius: 5, maxLift: 120, duration: 4, wipe: 0.6, transfer: 3 };
const r = purge.radius, diameter = 2*r;
export const printerBench = [1040,960,0,105]; // width, depth, centre X and Z

export function releaseWaste(slot, index, filament) {
  return {
    kind: 'purge', id: index+1, slot, filament,
    x: purge.x,
    y: purge.tip - 6,
    z: purge.z,
    vx: 34 + 24 * Math.sin(index * 2.4),
    vy: 0,
    vz: -12,
    spin: 0,
    resting: false,
    quiet: 0,
  };
}

function fly(p, dt) {
  p.vy -= 9810 * dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.z += p.vz * dt;
  p.spin += Math.hypot(p.vx,p.vy,p.vz)*dt/(r*3);
  if (p.z < -193 || p.z > -119 || p.y < 130) return;
  if (p.x < -89 + r || p.x > -46 - r) {
    p.x = Math.max(-89 + r, Math.min(-46 - r, p.x));
    p.vx *= -0.22;
  }
  const penetration = 336 + p.z + Math.SQRT2 * r - p.y;
  if (penetration > 0) {
    p.y += penetration / 2;
    p.z -= penetration / 2;
    const normal = Math.min(0, (p.vy - p.vz) / 2);
    p.vy -= 1.08 * normal;
    p.vz += 1.08 * normal;
    const friction = Math.exp(-dt * 5);
    p.vz *= friction;
    p.vy *= friction;
  }
}

// Equal-mass curls. Separate the contact envelopes, transfer momentum
// along the normal and let the tangled surfaces resist sliding.
function contact(a,b,held) {
  const dx = b.x-a.x, dy = b.y-a.y, dz = b.z-a.z;
  const d = Math.sqrt(dx*dx+dy*dy+dz*dz);
  if (d >= diameter) return;
  const x = d ? dx/d : 1, y = d ? dy/d : 0, z = d ? dz/d : 0;
  const u = b.vx-a.vx, v = b.vy-a.vy, w = b.vz-a.vz;
  const approach = Math.max(0,-(u*x+v*y+w*z));
  if (approach > 35 || diameter-d > .25) {
    a.resting = b.resting = false;
    a.quiet = b.quiet = 0;
  }
  const ma = a.resting ? 0 : 1, mb = b.resting || b === held ? 0 : 1;
  if (!ma && !mb) return;
  const depth = (diameter-d)/(ma+mb);
  if (b === held && a.y-y*depth <= r) {
    // When pressed against the mat the lower curl can only slide sideways.
    const offset = Math.sqrt(Math.max(0,diameter*diameter-(held.y-r)**2));
    const span = Math.hypot(dx,dz);
    const px = held.x - (span ? dx/span : 1)*offset;
    const pz = held.z - (span ? dz/span : 0)*offset;
    a.x = px;
    a.z = pz;
    a.y = r;
    bench(a);
    // Slide along the edge if trapped between the hand and a wall.
    if (a.z !== pz) a.x = held.x - (Math.sign(dx) || 1)*Math.sqrt(Math.max(0,offset**2-(a.z-held.z)**2));
    else if (a.x !== px) a.z = held.z - (Math.sign(dz) || 1)*Math.sqrt(Math.max(0,offset**2-(a.x-held.x)**2));
  } else {
    a.x -= ma*x*depth; a.y -= ma*y*depth; a.z -= ma*z*depth;
    b.x += mb*x*depth; b.y += mb*y*depth; b.z += mb*z*depth;
  }
  if (!approach) return;
  const impulse = (approach > 80 ? 1.2 : 1)*approach/(ma+mb);
  const tx = u+approach*x, ty = v+approach*y, tz = w+approach*z;
  const drag = Math.min(1/(ma+mb),.48*impulse/(Math.hypot(tx,ty,tz)+1e-9));
  const ix = impulse*x-drag*tx, iy = impulse*y-drag*ty, iz = impulse*z-drag*tz;
  a.vx -= ma*ix; a.vy -= ma*iy; a.vz -= ma*iz;
  b.vx += mb*ix; b.vy += mb*iy; b.vz += mb*iz;
}

// Keep curls on the mat and outside the printer footprint. Above the
// back opening the chute's own walls take over.
function bench(p) {
  if (p.y > 130) return;
  const [width,depth,cx,cz] = printerBench;
  const x = clamp(p.x,cx-width/2+r,cx+width/2-r);
  const z = clamp(p.z,cz-depth/2+r,cz+depth/2-r);
  if (p.x !== x) { p.x = x; p.vx = 0; }
  if (p.z !== z) { p.z = z; p.vz = 0; }
  const dx = 192+r-Math.abs(x), dz = 194+r-Math.abs(z);
  if (dx <= 0 || dz <= 0) return;
  if (dx < dz) { p.x += (Math.sign(x) || 1)*dx; p.vx = 0; }
  else { p.z += (Math.sign(z) || -1)*dz; p.vz = 0; }
}

function floor(p) {
  if (p.y > r || p.resting) return;
  p.y = r;
  if (p.vy >= 0) return;
  p.vy = p.vy < -110 ? -p.vy*.2 : 0;
  p.vx *= .54;
  p.vz *= .54;
}

// A pointer event can span many curl diameters. Sweep the held sphere in
// short steps without advancing gravity or the print clock between frames.
export function moveCurl(waste, held, x, y, z) {
  const [width,depth,cx,cz] = printerBench;
  const dx = clamp(x,cx-width/2+r,cx+width/2-r)-held.x;
  const dy = clamp(y,r,purge.maxLift)-held.y;
  const dz = clamp(z,cz-depth/2+r,cz+depth/2-r)-held.z;
  const length = Math.hypot(dx,dy,dz);
  if (!length) return;
  const steps = Math.ceil(length/(r*.4));
  // Limit the impulse from sparse pointer events to a gentle nudge.
  const speed = Math.min(100/length,60);
  held.vx = dx*speed;
  held.vy = dy*speed;
  held.vz = dz*speed;
  for (let i=0; i<steps; i++) {
    held.x += dx/steps;
    held.y += dy/steps;
    held.z += dz/steps;
    bench(held);
    for (const p of waste) {
      if (p === held || Math.abs(p.x-held.x)>diameter || Math.abs(p.z-held.z)>diameter) continue;
      if (p.y > held.y && p.y-held.y <= diameter) {
        p.resting = false;
        p.quiet = 0;
      }
      contact(p,held,held);
      floor(p);
    }
  }
  held.vx = held.vy = held.vz = 0;
}

export function advanceWaste(waste, seconds, held) {
  // A frame at 600× can span a whole fall. Only test moving pieces
  // against the pile and skip the rest of the interval once it sleeps.
  const pairs = [];
  while (seconds > 1e-10) {
    const dt = Math.min(1/480,seconds);
    seconds -= dt;
    let moving = false;
    for (const p of waste) if (!p.resting && p !== held) {
      moving = true;
      fly(p,dt);
      bench(p);
      floor(p);
    }
    if (!moving) break;
    pairs.length = 0;
    for (let i=0; i<waste.length; i++) {
      const a = waste[i];
      if (a.resting || a === held) continue;
      for (let j=0; j<waste.length; j++) {
        const b = waste[j];
        if (j<=i && !b.resting && b !== held) continue;
        if (Math.abs(a.y-b.y) <= diameter && Math.abs(a.x-b.x) <= diameter &&
            Math.abs(a.z-b.z) <= diameter) pairs.push(a,b);
      }
    }
    // Iterate contacts so a new impact can propagate down a stack.
    for (let pass=0; pass<6; pass++) {
      for (let k=0; k<pairs.length; k+=2) {
        const a = pairs[k], b = pairs[k+1];
        contact(a,b,held);
        floor(a);
        floor(b);
      }
    }
    for (const p of waste) if (!p.resting && p !== held) {
      p.quiet = p.vx*p.vx+p.vy*p.vy+p.vz*p.vz < 12*12 ? p.quiet+dt : 0;
      if (p.quiet >= .04) {
        p.vx = p.vy = p.vz = 0;
        p.resting = true;
      }
    }
  }
}
