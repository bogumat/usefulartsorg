import { CatmullRomCurve3, TubeGeometry, Vector3 } from '../three.js';
import { batch, box, cylinder, group, mesh, metal } from './tooling.js';

const rubber = metal(0x18191c, .12, .54), black = metal(0x0b0c0e, .22, .44);
const steel = metal(0xb1b4b9, .83, .3), band = metal(0xc47126, .4, .42);

function connector(frame, id, port) {
  const socket = group(frame, 'DIN ' + id, port,32,-89.5);
  socket.rotation.x = -Math.PI/2;
  box(socket, black, 0,.8,0, 32,2,23,1);
  for (const x of [-12,12]) cylinder(socket, steel, x,2,0, 1.6,.8,16);
  cylinder(socket, steel, 0,2,0, 9.6,3,36);
  cylinder(socket, black, 0,3.5,0, 7.9,2,32);
  cylinder(socket, steel, 0,6,0, 6.5,6,32);
  cylinder(socket, rubber, 0,17,0, 7,19,32);
  cylinder(socket, band, 0,22,0, 7.16,2,32);
  cylinder(socket, rubber, 0,32,0, 3.25,12,24,4.5);
  for (let n=0; n<6; n++) cylinder(socket, black, 0,27+n*1.55,0, 4.9-n*.2,.72,24);
  batch(socket);
  return group(socket, 'Strain relief', 0,38,0);
}

// Only the table motor changes position. Absorb its travel by varying the
// depth of a service loop and solving for the same arc length on the bench.
function route({ route, length }, start, finish, approach) {
  const a = start.toArray(), b = finish.toArray();
  const curve = slack => new CatmullRomCurve3([start, ...route(a,b,slack).map(p => new Vector3(...p)), approach, finish]);
  if (!length) return curve(0);
  let lo = 0, hi = 230;
  for (let i=0; i<12; i++) {
    const mid = (lo + hi)/2;
    if (curve(mid).getLengths(48).at(-1) < length) lo = mid;
    else hi = mid;
  }
  return curve((lo + hi)/2);
}

// Bend an existing tube in place. Reuse its index, UV and vertex buffers.
export function bend(tube, curve) {
  tube.parameters.path = curve;
  const { tubularSegments: n, radialSegments: sides, radius } = tube.parameters;
  const { position, normal } = tube.attributes;
  const centres = curve.getSpacedPoints(n);
  const axis = new Vector3(), across = new Vector3(0,1,0), side = new Vector3(), v = new Vector3();
  for (let i=0; i<=n; i++) {
    const p = centres[i];
    p.y = Math.max(p.y, radius + .1);
    axis.subVectors(centres[Math.min(i+1,n)], centres[Math.max(0,i-1)]).normalize();
    side.crossVectors(axis, across).normalize();
    across.crossVectors(side, axis).normalize();
    for (let j=0; j<=sides; j++) {
      const a = j/sides * Math.PI*2, k = i*(sides+1) + j;
      v.copy(across).multiplyScalar(-Math.cos(a)).addScaledVector(side, Math.sin(a));
      normal.setXYZ(k, v.x,v.y,v.z);
      v.multiplyScalar(radius).add(p);
      position.setXYZ(k, v.x,v.y,v.z);
    }
  }
  position.needsUpdate = normal.needsUpdate = true;
  tube.computeBoundingSphere();
}

export function connectMotor(assembly, frame, id, spec, outlet) {
  const end = connector(frame, id, spec.port);
  const relative = (object, y=0) => assembly.worldToLocal(object.localToWorld(new Vector3(0,y,0)));
  const finish = relative(end), approach = relative(end, 17);
  let start, tube;
  return () => {
    const next = relative(outlet);
    if (start && next.equals(start)) return;
    start = next;
    const curve = route(spec, start, finish, approach);
    if (!tube) {
      tube = new TubeGeometry(curve, 88, 3.25, 10);
      mesh(assembly, rubber, tube, 0,0,0).name = 'Lead' + id;
    }
    bend(tube, curve);
  };
}
