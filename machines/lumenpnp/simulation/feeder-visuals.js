import { mm } from '../../../engine/mechanics/mechanics.js';
import { CanvasTexture, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, SRGBColorSpace } from '../../../engine/rendering/three.js';
import { slotNumbers } from './slots.js';
import { fitCarrier } from './fit-carrier.js';
import { railView } from './feeder-views.js';
import { worldX, worldZ } from './layout.js';
import { driveRadius, lanes, peelRadius, pickY, reelCentre, reelRadius } from './pulse.js';

// Recycle whole pitches only when hidden inside the housing. The last
// pocket centre is at 72 mm on 12 mm pitch and 80 mm otherwise.
const tapeTravel = 48;
export const coveredPocket = pitch => Math.floor(80 / pitch) * pitch - tapeTravel;

// Paint over the stock nose label and reuse the same texture on the rack.
function makeTag(slot, rack, x, lane) {
  if (typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 112;
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  const tag = new Mesh(new PlaneGeometry(13.25 * mm, 4.55 * mm),
    new MeshBasicMaterial({ map, toneMapped: false }));
  tag.position.set(0, 4.75 * mm, -22 * mm);
  tag.rotation.x = -Math.PI / 2;
  slot.add(tag);
  if (lane.kind) {
    const label = tag.clone();
    label.rotation.x = 0;
    label.position.set(x, -19 * mm, 554.6 * mm);
    label.scale.set(1.05, 1.6, 1);
    rack.add(label);
  }
  const ctx = canvas.getContext('2d');
  return {
    paint(wrong) {
      tag.visible = !!lane.kind || wrong;
      if (!tag.visible) return;
      ctx.fillStyle = wrong ? '#7a231c' : '#211935';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 63px monospace';
      ctx.fillStyle = '#ffffff';
      if (lane.width === 16) {
        ctx.font = 'bold 34px monospace';
        ctx.fillText(slotNumbers(lane), 58, 37);
        ctx.font = 'bold 30px monospace';
        ctx.fillText('16 mm', 58, 79);
      } else ctx.fillText(lane.slot, 58, 58);
      ctx.font = 'bold 57px monospace';
      ctx.fillStyle = wrong ? '#ffbd75' : '#82ffe3';
      const text = wrong ? 'CHECK' : lane.code;
      ctx.fillText(text.length > 8 ? text.slice(0, 7) + '…' : text, 208, 58, 192);
      map.needsUpdate = true;
    },
    dispose() {
      map.dispose();
      tag.geometry.dispose();
      tag.material.dispose();
    },
  };
}

// Lower the selected reel, draw its tape over the guide, then engage the
// carrier and peel film. Keep the supply end fixed at the reel tangent.
function loading({ reel, supply, tape, film }, length) {
  const run = supply.parent, start = run.position.clone();
  const c = Math.cos(run.rotation.x), s = -Math.sin(run.rotation.x);
  const height = reel.position.y;
  return teaching => {
    const mounted = teaching?.mounted ?? 1, threaded = teaching?.threaded ?? 1;
    reel.visible = mounted > 0;
    reel.position.y = height + (1 - mounted) * 160 * mm;
    const drawn = Math.min(1, threaded / .6);
    // Until the leader reaches the guide only the reel turns.
    reel.rotation.x += (1 - drawn) * length / (mm * reelRadius);
    run.visible = drawn > 0;
    run.scale.z = drawn || 1;
    run.position.z = start.z + (1 - drawn) * c * length;
    run.position.y = start.y + (1 - drawn) * s * length;
    supply.visible = drawn === 1;
    tape.visible = threaded >= .6;
    for (const piece of film) piece.visible = threaded === 1;
  };
}

// Share the mesh buffers from the eight stock assemblies. Each installation
// gets independent pivots and status lights, including repeated packages.
function install(lane, kit, rack, bank) {
  const { type, slot, rear, pitch } = lane;
  const source = lane.kind === 'resistor' ? 'r680k' : lane.kind ?? type;
  const stock = lanes.find(l => l.type === source);
  const housing = lane.width >= 12 ? 'ic' : lane.paper ? 'r680k' : 'diode';
  const i = stock ? lanes.indexOf(stock) : lanes.findIndex(l => l.type === housing);
  const stockIndex = lanes.findIndex(l => l.slot === slot);
  const suffix = stockIndex < 0 ? 'Slot' + slot : stockIndex;
  const x = worldX(lane.x) * (rear ? -1 : 1) * mm;
  function clone(parent, name) {
    const object = kit.get(name + i).clone();
    object.position.x = x;
    object.name = name + suffix;
    parent.add(object);
    return object;
  }
  function pivot(root, name) {
    const part = root.getObjectByName(name + i);
    part.name = name + suffix;
    return part;
  }
  const body = kit.get('Slot' + lanes[i].slot).clone();
  body.name = 'Slot' + slot;
  body.position.x = x;
  bank.add(body);
  const guide = clone(rack, 'Guide');
  const reel = clone(rack, 'Reel');
  const run = clone(rack, 'Tangent'), supply = pivot(run, 'Supply');
  const length = (reelCentre.z * mm - run.position.z) * Math.cos(run.rotation.x) -
    (reelCentre.y * mm - run.position.y) * Math.sin(run.rotation.x);
  const film = [];
  let led;
  body.traverse(piece => {
    if (piece.material?.name === 'Peel film') film.push(piece);
    if (piece.material?.name === 'Feed ' + i + ' LEDs') {
      led = piece.material.clone();
      piece.material = led;
    }
  });
  const feed = {
    type, pitch, shift: 0, reel, supply, film, led, tag: makeTag(body, rack, x, lane),
    tape: pivot(body, 'Tape'), drive: pivot(body, 'Drive'),
    upper: pivot(body, 'UpperPeel'), lower: pivot(body, 'LowerPeel'),
  };
  const dispose = stock ? undefined : fitCarrier(feed, lane, lanes[i], i, body, guide, length / mm);
  return { ...feed, load: loading(feed, length), dispose };
}

function installRail(occupied, kit, { bank, rack }, feeds) {
  bank.clear();
  rack.clear();
  if (!occupied.length) return;
  const { rear, y } = occupied[0];
  if (rear) {
    bank.rotation.y = rack.rotation.y = Math.PI;
    bank.position.z = (worldZ(y) - worldZ(pickY)) * mm;
    rack.position.z = (worldZ(y) + worldZ(pickY)) * mm;
  }
  const left = kit.get('RackLeft').clone(), right = kit.get('RackRight').clone();
  const bars = kit.get('RackBars').clone();
  const span = right.position.x - left.position.x;
  const xs = occupied.map(l => worldX(l.x) * (rear ? -1 : 1));
  left.position.x = (Math.min(...xs) - 17) * mm;
  right.position.x = (Math.max(...xs) + 17) * mm;
  bars.scale.x = (right.position.x - left.position.x) / span;
  bars.position.x = (right.position.x + left.position.x) / 2;
  rack.add(left, right, bars);
  if (!occupied[0].kind) rack.add(kit.get('RackLabels').clone());
  for (const lane of occupied) feeds.set(lane.type, install(lane, kit, rack, bank));
}

export function feederVisuals(node, model, station) {
  const feeders = node('PulseFeeder'), reels = node('ReelRack');
  const kit = new Map([...feeders.children, ...reels.children].map(part => [part.name, part]));
  feeders.clear();
  reels.clear();
  const rails = [false, true].map(rear => {
    const bank = new Object3D(), rack = new Object3D();
    feeders.add(bank);
    reels.add(rack);
    station(bank, rear ? 'Rear feeders' : 'Front feeders', railView('Feeders', rear));
    station(rack, rear ? 'Rear supply reels' : 'Front supply reels', railView('Reels', rear));
    return { rear, bank, rack };
  });
  const feeds = new Map();
  let installed;
  return () => {
    if (installed !== model.bank) {
      for (const { led, tag, dispose } of feeds.values()) {
        dispose?.();
        led.dispose();
        tag?.dispose();
      }
      feeds.clear();
      installed = model.bank;
      for (const rail of rails)
        installRail(installed.lanes.filter(l => !!l.rear === rail.rear), kit, rail, feeds);
    }
    for (const feed of feeds.values()) {
      const { type, pitch, tape, drive, reel, supply, upper, lower, led, tag } = feed;
      const teaching = model.teaching?.type === type ? model.teaching : null;
      const distance = model.feedDistance(type) + (teaching?.travel ?? 0);
      const travel = distance - model.reels[type].skipped * pitch;
      feed.shift = Math.max(0, Math.ceil((travel - tapeTravel) / pitch)) * pitch;
      tape.position.z = (feed.shift - travel) * mm;
      supply.position.z = -(distance % pitch) * mm;
      drive.rotation.x = -distance / driveRadius;
      reel.rotation.x = -distance / reelRadius;
      upper.rotation.x = -distance / peelRadius;
      lower.rotation.x = distance / peelRadius;
      const wrong = model.reels[type].loaded !== type;
      if (feed.wrong !== wrong) tag?.paint(wrong);
      feed.wrong = wrong;
      if (teaching || feed.active) feed.load(teaching);
      feed.active = !!teaching;
      led.emissive.setHex(model.fault?.type === type ? 0xff3820 : model.feeding === type ? 0x32ffb1 : 0);
    }
    return feeds;
  };
}
