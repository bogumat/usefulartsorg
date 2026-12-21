import { Box3, Vector3 } from '../rendering/three.js';

const gravity = 9810; // mm/s²

// Without WebAssembly, keep the piece's orientation and approximate contact
// with its world-space bounds. A turned bar starts at its end face, while
// plates, prints and cutouts use an origin below the centre of the piece.
function bounds({ stock, position, rotation }) {
  const { length, width, height, diameter } = stock.spec;
  const bottom = diameter ? -diameter/2 : stock.path?.piece?.bottom ?? 0;
  const left = diameter ? 0 : -length/2;
  const box = new Box3(), point = new Vector3();
  for (const x of [left,left + length]) for (const y of [bottom,bottom + (height ?? diameter)]) {
    for (const z of [-.5,.5]) {
      point.set(x,y,z*(width ?? diameter));
      box.expandByPoint(point.applyQuaternion(rotation));
    }
  }
  return box.translate(point.fromArray(position));
}

export function intersectsBasic(part, centre, size, margin = 0) {
  const box = new Box3().setFromCenterAndSize(new Vector3(...centre),new Vector3(...size));
  return box.expandByScalar(margin).intersectsBox(bounds(part));
}

function carry(parts, grip, dt) {
  // The pointer and grip use centimetres internally. The bench, supports
  // and part poses are in millimetres. Preserve the exact off-centre grip.
  const { part, local, target, floor } = grip;
  const anchor = new Vector3().copy(local).applyQuaternion(part.rotation).multiplyScalar(10);
  const x = target.x*10, z = target.z*10;
  const y = Math.max(target.y*10, floor?.(x,z) ?? 0);
  part.position = [x-anchor.x,y-anchor.y,z-anchor.z];
  part.velocity = [0,0,0];
  grip.age += dt;
  if (grip.finishing) parts.drop();
}

export function advanceBasic(parts, machine, dt) {
  parts.active = false;
  const surfaces = [];
  for (const support of parts.supports) {
    if (support.enabled && !support.enabled(machine)) continue;
    const [u,v,w] = support.at?.(machine) ?? [0,0,0];
    for (const [x,y,z,b,h,d] of support.boxes) {
      const top = v+y+h/2;
      // Same overhead clearance as manual pickup. The build plate can
      // travel higher than the ordinary bench fixtures.
      if (top > 122 && !support.bed && !support.table) continue;
      surfaces.push([u+x-b/2,u+x+b/2,w+z-d/2,w+z+d/2,top,support.bed || support.table]);
    }
    if (support.table && machine.stock) {
      // A newly cut island sits in its pocket. Only catch pieces dropped
      // from above so they remain pickable on top of the surrounding blank.
      const [x,y,z] = machine.process.stockOrigin(machine);
      const { length, width, height } = machine.stock.spec;
      surfaces.push([x-length/2,x+length/2,z-width/2,z+width/2,y+height]);
    }
  }
  // Resolve the lowest pieces first so resting stacks need no solver.
  const free = [];
  for (const part of parts.items) {
    if (part.onSpring) { parts.active = true; continue; }
    // A later solver retry must not replay a lathe's initial ejection spin.
    part.spin = { x:0, y:0, z:0 };
    const held = parts.grip?.part === part;
    if (held) {
      carry(parts,parts.grip,dt);
      parts.active = true;
    }
    free.push({ part, held, box:bounds(part) });
  }
  free.sort((a,b) => a.box.min.y - b.box.min.y);
  for (const { part, held, box:{min,max} } of free) {
    let floor = 0;
    for (const [left,right,back,front,top,moving] of surfaces) {
      if (right <= min.x || left >= max.x || front <= min.z || back >= max.z) continue;
      if (moving || top <= min.y + .1) floor = Math.max(floor,top);
    }
    if (held) {
      part.position[1] += Math.max(0,floor - min.y);
      continue;
    }
    const fall = (part.velocity[1] - gravity*dt/2)*dt;
    const landed = min.y + fall <= floor + 1e-6;
    part.velocity = [0,landed ? 0 : part.velocity[1] - gravity*dt,0];
    const [x,y,z] = part.position;
    part.position = [x,y + (landed ? floor - min.y : fall),z];
    if (landed) surfaces.push([min.x,max.x,min.z,max.z,floor + max.y-min.y]);
    else parts.active = true;
  }
}
