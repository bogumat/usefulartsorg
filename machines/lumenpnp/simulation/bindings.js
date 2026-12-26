import { ControlTargets } from '../../../engine/interactions/interactions.js';
import { mm } from '../../../engine/mechanics/mechanics.js';
import { AdditiveBlending, CanvasTexture, Object3D, Sprite, SpriteMaterial } from '../../../engine/rendering/three.js';
import { carriers, poseChain } from './chains.js';
import { boardZ, height, nozzles, stripZ, travelZ, worldX, worldZ } from './layout.js';
import { boards } from './boards.js';
import { driveRadius, peelRadius, reelRadius, lanes, pulsePlacements } from './pulse.js';
import { feederVisuals } from './feeder-visuals.js';
import { customBoard } from './custom-board.js';
import { transform } from './registration.js';
import { observedSite } from './inspection.js';
import { cameras } from './vision.js';

const radians = degrees => degrees * Math.PI / 180;

function amberGlow() {
  if (typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const light = ctx.createRadialGradient(32,32,0,32,32,32);
  for (const [r, alpha] of [[0,1], [.12,.95], [.32,.4], [.62,.09], [1,0]])
    light.addColorStop(r, 'rgba(255,255,255,' + alpha + ')');
  ctx.fillStyle = light;
  ctx.fillRect(0,0,64,64);
  return new SpriteMaterial({ map: new CanvasTexture(canvas), color: 0xff9c28, toneMapped: false,
    blending: AdditiveBlending, depthWrite: false });
}

export function bind(scene, model) {
  const node = name => scene.getObjectByName(name);
  const base = node(model.spec.base), gantry = node('Gantry'), head = node('Head');
  const targets = new ControlTargets(model);
  function station(object, title, view, kind = 'station') {
    const component = { view, get title() { return typeof title === 'function' ? title() : title; } };
    targets.set(object, { object, kind, component });
  }
  station(head, 'Dual nozzle head', 'Nozzles', 'head');
  station(node('Board'), 'Practice board', 'Practice PCB');
  station(node('Feeder'), '8 mm strip feeder', 'Practice strip');
  station(node('PulseBoard'), 'Pulse 12', 'Pulse PCB');
  station(node('PulseFeeder'), () => model.bank.label + ' · Powered feeders', 'Feeders');
  station(node('ReelRack'), () => model.bank.label + ' · Supply reels', 'Reels');
  station(node('BottomCamera'), 'Up-looking camera', 'Up camera');

  const pickWindow = new Object3D();
  pickWindow.name = 'PickWindow';
  node('PulseFeeder').add(pickWindow);
  const feeds = lanes.map(({ type, pitch }, i) => ({
    type, pitch, tape: node('Tape' + i), reel: node('Reel' + i), drive: node('Drive' + i),
    upper: node('UpperPeel' + i), lower: node('LowerPeel' + i), supply: node('Supply' + i),
  }));
  const showReel = feederVisuals(feeds);
  const tips = nozzles.map((_, i) => ({ slide: node('Slide' + (i + 1)), shaft: node('N' + (i + 1)) }));
  const practice = node('Board'), pulse = node('PulseBoard');
  const practiceParts = boards.practice.placements.map(p => node(p.ref));
  const pulseParts = pulsePlacements.map(p => node('Pulse' + p.ref));
  const handParts = node('PulseHandParts');
  const lamps = [], glow = amberGlow();
  pulsePlacements.forEach(({ type, ref }, i) => {
    if (type !== 'led') return;
    pulseParts[i].traverse(child => {
      if (child.material?.name !== 'Amber lens') return;
      // The GLB shares its lens material between all twelve packages.
      child.material = child.material.clone();
      const halo = glow && new Sprite(glow);
      if (halo) {
        halo.scale.setScalar(9 * mm);
        base.add(halo);
      }
      lamps.push({ ref, lens: child.material, part: pulseParts[i], halo });
    });
  });
  let imported = null, custom;
  function swapFixture() {
    if (imported === model.imported) return;
    if (custom) {
      targets.delete(custom.board);
      custom.board.removeFromParent();
      for (const part of custom.parts) part.removeFromParent();
      custom.dispose();
    }
    imported = model.imported;
    custom = imported && customBoard(node, imported);
    if (custom) {
      base.add(custom.board);
      station(custom.board, imported.name, 'Pulse PCB');
    }
  }

  function mountBoard(group, id, parts) {
    const { board, placements, pockets, lanes } = model.fixtures[id];
    const { mount, correction } = model.setups[id].registration;
    group.position.x = worldX(board.x + mount.x) * mm;
    group.position.z = worldZ(board.y + mount.y) * mm;
    group.rotation.y = radians(mount.angle);
    const count = model.countFor(id);
    parts.forEach((part, index) => {
      part.visible = group.visible;
      if (!part.visible) return;
      const site = placements[index], pocket = pockets[index];
      const held = model.boardId === id ? model.held.indexOf(index) : -1;
      const placed = index < count;
      const lane = lanes.find(l => l.type === site.type);
      const error = model.pickupError(index, id);
      if (held !== -1) {
        const { shaft } = tips[held];
        if (part.parent !== shaft) shaft.add(part);
        const offset = model.teaching?.offset ?? model.board.pockets[index].calibrated;
        part.position.set((error.x - (offset?.x ?? 0)) * mm, -lane.height * mm, ((offset?.y ?? 0) - error.y) * mm);
        part.rotation.y = radians(error.angle);
      } else if (id !== 'practice' && !placed) {
        const { tape } = feeds.find(f => f.type === site.type);
        const reel = model.reels[site.type];
        const gap = reel.fault === 'empty' ? lane.pitch : 0;
        if (part.parent !== tape) tape.add(part);
        part.position.set((.5 + error.x) * mm, 0, (pocket.offset + gap - error.y) * mm);
        part.rotation.y = radians(error.angle);
      } else {
        if (part.parent !== base) base.add(part);
        const scan = model.boardId === id && model.inspection;
        const p = scan ? observedSite(scan, index) : placed ? transform(site, board, correction)
          : { x: pocket.x + error.x, y: pocket.y + error.y, angle: error.angle };
        if (!p) { part.visible = false; return; }
        part.position.set(worldX(p.x) * mm, height(placed ? boardZ + (p.lift ?? 0) : stripZ) * mm, worldZ(p.y) * mm);
        part.rotation.y = radians(p.angle);
      }
    });
  }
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
    // After each gap clears, rebase the repeating carrier and its parts
    // together by one pitch. Keep full travel on the reel and gears.
    swapFixture();
    pulse.visible = model.mounted === 'pulse';
    handParts.visible = model.testing;

    mountBoard(practice, 'practice', practiceParts);
    mountBoard(pulse, 'pulse', pulseParts);
    for (const { ref, lens, part, halo } of lamps) {
      const on = model.lit(ref);
      lens.emissive.setHex(on ? 0xff8c05 : 0);
      lens.emissiveIntensity = 4;
      if (halo) {
        halo.visible = on;
        if (on) {
          halo.position.copy(part.position);
          halo.position.y += .85 * mm;
        }
      }
    }
    if (custom) {
      custom.board.visible = !pulse.visible;
      mountBoard(custom.board, 'custom', custom.parts);
    }
    pickWindow.position.x = worldX(model.bank.pockets[model.pickIndex].x) * mm;
    feeds.forEach(({ type, pitch, tape, drive, reel, supply, upper, lower }, i) => {
      const distance = model.feedDistance(type) + (model.teaching?.type === type ? model.teaching.travel : 0);
      tape.position.z = -(distance - model.reels[type].skipped * pitch) * mm;
      supply.position.z = -(distance % pitch) * mm;
      drive.rotation.x = -distance / driveRadius;
      reel.rotation.x = -distance / reelRadius;
      showReel(i, pulse.visible ? undefined : model.bank.lanes[i], model.reels[type].loaded !== type, model.teaching);
      upper.rotation.x = -distance / peelRadius;
      lower.rotation.x = distance / peelRadius;
      const bad = model.fault?.type === type;
      leds['Feed ' + i + ' LEDs'].emissive.setHex(bad ? 0xff3820 : model.feeding === type ? 0x32ffb1 : 0);
    });
    leds['Top LEDs'].emissive.setHex(model.manual || model.action === 'locate' ? 0xfff4cf : 0);
    leds['Bottom LEDs'].emissive.setHex(model.action === 'align' ? 0xfff4cf : 0);
    scene.updateMatrixWorld(true);
  }
  return { base, node, targets, update, ...cameras(head, node('BottomCamera'), model, update) };
}
