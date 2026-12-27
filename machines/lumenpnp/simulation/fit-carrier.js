import { mm } from '../../../engine/mechanics/mechanics.js';
import { BoxGeometry, CylinderGeometry, Mesh, PlaneGeometry, mergeGeometries } from '../../../engine/rendering/three.js';
import { carrierWeb } from './carrier.js';

// Use the housing, motors and materials from the nearest stock feeder.
// The holes, seats and incoming tape follow the actual part and pitch.
export function fitCarrier(feed, lane, stock, i, body, guide, length) {
  const { tape, supply, reel, drive } = feed;
  const { width, pitch, pocketX = .5 } = lane;
  const scale = width / stock.width;
  body.scale.x = guide.scale.x = reel.scale.x = supply.parent.scale.x = scale;
  // Children of Tape include physical parts. Keep their world scale at 1.
  tape.scale.x = supply.scale.x = 1 / scale;
  drive.position.x = (1.75 - width / 2) * mm / scale;
  const lift = Math.max(0, lane.height - stock.height);
  body.getObjectByName('Bridge' + i).position.y += lift * mm;
  body.getObjectByName('Guides' + stock.slot).scale.y *= 1 + lift / 2.5;
  if (scale !== 1) body.getObjectByName('Width' + i).visible = false;

  const geometries = [];
  function replace(group) {
    const materials = new Map();
    group.traverse(child => {
      if (child.material) materials.set(child.material.name, child.material);
    });
    group.clear();
    return (geometry, name) => {
      geometries.push(geometry);
      const mesh = new Mesh(geometry.scale(mm, mm, mm), materials.get(name));
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    };
  }
  const carrier = replace(tape);
  const { web, seats } = carrierWeb(lane);
  carrier(web, lane.paper ? 'Silkscreen' : 'Embossed carrier');
  carrier(mergeGeometries(seats.map(([x, y, z, w, h, d]) =>
    new BoxGeometry(w, h, d).translate(x, y, z))), lane.paper ? 'Machined steel' : 'Rubber');

  const marks = replace(supply);
  const holes = [], pockets = [];
  for (let z = pitch; z < length; z += 4) {
    holes.push(new CylinderGeometry(.75, .75, .02, 8).translate(1.75 - width / 2, .37, z));
    if (z % pitch === 0) pockets.push(new PlaneGeometry(lane.length + .55, lane.depth + .4)
      .rotateX(-Math.PI / 2).translate(pocketX, .37, z + 2));
  }
  marks(mergeGeometries(holes), 'Rubber');
  marks(mergeGeometries(pockets), 'Black carrier tape');
  return () => geometries.forEach(geo => geo.dispose());
}
