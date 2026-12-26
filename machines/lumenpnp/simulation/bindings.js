import { ControlTargets } from '../../../engine/interactions/interactions.js';
import { mm } from '../../../engine/mechanics/mechanics.js';
import { Object3D } from '../../../engine/rendering/three.js';
import { carriers, poseChain } from './chains.js';
import { boardZ, height, nozzles, stripZ, travelZ, worldX, worldZ } from './layout.js';
import { boards } from './boards.js';
import { driveRadius, peelRadius, reelRadius, lanes, pulsePockets } from './pulse.js';
import { upCamera } from './vision.js';

const radians = degrees => degrees * Math.PI / 180;

export function bind(scene, model) {
  const node = name => scene.getObjectByName(name);
  const base = node(model.spec.base), gantry = node('Gantry'), head = node('Head');
  const targets = new ControlTargets(model);
  function station(object, title, view, kind = 'station') {
    targets.set(object, { object, kind, component: { title, view } });
  }
  station(head, 'Dual nozzle head', 'Nozzles', 'head');
  station(node('Board'), 'Practice board', 'Practice PCB');
  station(node('Feeder'), '8 mm strip feeder', 'Practice strip');
  station(node('PulseBoard'), 'Pulse 12', 'Pulse PCB');
  station(node('PulseFeeder'), 'Pulse 12 · Powered feeders', 'Feeders');
  station(node('ReelRack'), 'Pulse 12 · Supply reels', 'Reels');
  station(node('BottomCamera'), 'Up-looking camera', 'Up camera');

  const pickWindow = new Object3D();
  pickWindow.name = 'PickWindow';
  node('PulseFeeder').add(pickWindow);
  const feeds = lanes.map(({ type, pitch }, i) => ({
    type, pitch, tape: node('Tape' + i), reel: node('Reel' + i), drive: node('Drive' + i),
    upper: node('UpperPeel' + i), lower: node('LowerPeel' + i), supply: node('Supply' + i),
  }));
  const tips = nozzles.map((_, i) => ({ slide: node('Slide' + (i + 1)), shaft: node('N' + (i + 1)) }));
  const parts = Object.values(boards).flatMap(({ id, placements, pockets, lanes }) =>
    placements.map((site, index) => ({
      id, index, site, pocket: pockets[index],
      tape: id === 'pulse' ? feeds.find(f => f.type === site.type).tape : null,
      part: node((id === 'pulse' ? 'Pulse' : '') + site.ref),
      thickness: lanes.find(lane => lane.type === site.type).height,
    })));
  const chains = carriers.map(({ axis, count, radius }) => ({
    axis, radius, links: Array.from({ length: count }, (_, i) => node(axis + 'Link' + i)),
  }));
  const leds = {};
  base.traverse(child => {
    if (child.material?.name?.endsWith(' LEDs')) leds[child.material.name] = child.material;
  });

  function update() {
    const x = worldX(model.x), z = worldZ(model.y);
    gantry.position.z = z * mm;
    head.position.x = x * mm;
    for (const { axis, links, radius } of chains) poseChain(links, radius, axis === 'X' ? x : 20 - z);
    tips.forEach(({ slide, shaft }, i) => {
      slide.position.y = height(i === 0 ? model.z : 2 * travelZ - model.z) * mm;
      shaft.rotation.y = radians(model.angles[i]);
    });
    // All of a feeder's moving elements share one linear distance. Only
    // the repeating pattern on the straight supply span wraps by pitch.
    pickWindow.position.x = worldX(pulsePockets[model.pickIndex].x) * mm;
    feeds.forEach(({ type, pitch, tape, drive, reel, supply, upper, lower }, i) => {
      const distance = model.feedDistance(type);
      tape.position.z = -distance * mm;
      supply.position.z = -(distance % pitch) * mm;
      drive.rotation.x = -distance / driveRadius;
      reel.rotation.x = -distance / reelRadius;
      upper.rotation.x = -distance / peelRadius;
      lower.rotation.x = distance / peelRadius;
      leds['Feed ' + i + ' LEDs'].emissive.setHex(model.feeding === type ? 0x32ffb1 : 0);
    });
    parts.forEach(({ part, id, index, site, pocket, thickness, tape }) => {
      const held = model.boardId === id ? model.held.indexOf(index) : -1;
      const placed = index < model.countFor(id);
      if (held !== -1) {
        // Reparent only on transfer. Translation and rotation now follow
        // the actual tip and the underside of the part sits on the pads.
        const { shaft } = tips[held];
        if (part.parent !== shaft) shaft.add(part);
        part.position.set(0, -thickness * mm, 0);
        part.rotation.y = 0;
      } else if (tape && !placed) {
        if (part.parent !== tape) tape.add(part);
        part.position.set(.5 * mm, 0, pocket.offset * mm);
        part.rotation.y = 0;
      } else {
        if (part.parent !== base) base.add(part);
        const p = placed ? site : pocket;
        part.position.set(worldX(p.x) * mm, height(placed ? boardZ : stripZ) * mm, worldZ(p.y) * mm);
        part.rotation.y = placed ? radians(site.angle) : 0;
      }
    });
    leds['Top LEDs'].emissive.setHex(model.action === 'locate' ? 0xfff4cf : 0);
    leds['Bottom LEDs'].emissive.setHex(model.action === 'align' ? 0xfff4cf : 0);
    scene.updateMatrixWorld(true);
  }
  return { base, node, targets, update, monitor: upCamera(node('BottomCamera'), model, update) };
}
