import { mm } from '../../../engine/mechanics/mechanics.js';
import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from '../../../engine/rendering/three.js';
import { reelCentre, reelRadius } from './pulse.js';

// Only exchange the carrier meshes, leaving pivots, moving parts and slot
// numbers where they are. Copies reuse the original GLB buffers and materials.
function carrier(parent, original = parent.children.slice()) {
  let mounted = original;
  return {
    original,
    load(source) {
      for (const part of mounted) parent.remove(part);
      mounted = source === this ? original : source?.original.map(part => part.clone()) ?? [];
      for (const part of mounted) {
        part.visible = true;
        parent.add(part);
      }
    },
    show(visible) {
      for (const part of mounted) part.visible = visible;
    },
  };
}

function tapePath({ tape, reel, supply }) {
  const run = supply.parent;
  const parts = [
    carrier(tape), carrier(reel), carrier(supply),
    carrier(run, run.children.filter(child => child !== supply)),
  ];
  tape.parent.traverse(child => {
    if (child.material?.name === 'Peel film') parts.push(carrier(child.parent, [child]));
  });
  return parts;
}

// Cover the baked value on the feeder nose. One small canvas per slot is
// reused across imports and only repainted on assignment or reel changes.
function makeTag(slot) {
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
  const ctx = canvas.getContext('2d');
  return (lane, wrong) => {
    tag.visible = !!lane;
    if (!lane) return;
    ctx.fillStyle = wrong ? '#7a231c' : lane.kind ? '#211935' : '#202126';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 63px monospace';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(lane.slot, 58, 58);
    ctx.font = 'bold 57px monospace';
    ctx.fillStyle = wrong ? '#ffbd75' : lane.kind ? '#82ffe3' : '#9799a3';
    const text = wrong ? 'CHECK' : lane.code || '—';
    ctx.fillText(text.length > 8 ? text.slice(0, 7) + '…' : text, 208, 58, 192);
    map.needsUpdate = true;
  };
}

// Lower the selected reel, draw its tape over the guide, then engage the
// carrier and peel film. Keep the supply end fixed at the reel tangent.
function loading({ reel, supply, tape }, path) {
  const run = supply.parent, start = run.position.clone();
  const c = Math.cos(run.rotation.x), s = -Math.sin(run.rotation.x);
  const length = (reelCentre.z * mm - start.z) * c + (reelCentre.y * mm - start.y) * s;
  const height = reel.position.y, film = path.slice(4);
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
    for (const piece of film) piece.show(threaded === 1);
  };
}

export function feederVisuals(feeds) {
  // Capture each kit before any loose components are parented to the tapes.
  const paths = feeds.map(tapePath);
  // The middle resistor reel has no outboard Pulse-specific lot sticker.
  const sources = new Map(feeds.map(({ type }, i) => [type, paths[i]]));
  sources.set('resistor', sources.get('r680k'));
  const slots = feeds.map((feed, i) => ({ load: loading(feed, paths[i]) }));
  return (i, lane, wrong, teaching) => {
    const slot = slots[i];
    if (slot.lane !== lane) {
      const source = lane ? sources.get(lane.kind) : paths[i];
      paths[i].forEach((part, j) => part.load(source?.[j]));
      if (lane && !slot.paint) slot.paint = makeTag(feeds[i].tape.parent);
    }
    const active = teaching?.type === feeds[i].type;
    if (active || slot.active) slot.load(active ? teaching : null);
    slot.active = active;
    if (slot.lane !== lane || slot.wrong !== wrong) slot.paint?.(lane, wrong);
    slot.lane = lane;
    slot.wrong = wrong;
  };
}
