import { ExtrudeGeometry, Path, Shape, Vector2 } from '../../../engine/rendering/three.js';

function rect(x, z, w, d) {
  const u = w / 2, v = d / 2;
  return new Shape([[-u, -v], [u, -v], [u, v], [-u, v]].map(([a, b]) => new Vector2(x + a, z + b)));
}

// The generator and runtime imports use the same moving carrier. All
// pitches have a pocket centred on the pickup line at local Z = 0.
export function carrierWeb({ width, pitch, length, depth, height, pocketX = .5 }) {
  const front = pitch === 12 ? -17 : -11.75, back = 84;
  const shape = rect(0, (front + back) / 2, width, back - front);
  for (let z = pitch === 12 ? -14 : -10; z < back; z += 4) {
    const hole = new Path();
    hole.absarc(1.75 - width / 2, z, .75, 0, Math.PI * 2);
    shape.holes.push(hole);
  }
  const w = length + .42, d = depth + .46, seats = [];
  for (let z = pitch === 12 ? -12 : -8; z + d / 2 < back; z += pitch) {
    shape.holes.push(rect(pocketX, z, w, d));
    seats.push([pocketX, -.1, z, w + .12, .2, d + .12]);
  }
  const wall = height + .06;
  const web = new ExtrudeGeometry(shape, { bevelEnabled: false, depth: wall, curveSegments: 5 });
  return { web: web.rotateX(Math.PI / 2).translate(0, wall, 0), seats };
}
