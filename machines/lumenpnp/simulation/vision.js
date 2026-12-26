import { Color, PerspectiveCamera, PointLight, Vector3, Vector4 } from '../../../engine/rendering/three.js';
import { mm } from '../../../engine/mechanics/mechanics.js';
import { camera, nozzles } from './layout.js';

// 18 mm across the short side at 20 mm from the lens before magnification.
// Use the same field angle for the rendering and the alignment overlay.
const field = .9;
export const lensHeight = 65.5;
export const fieldAt = (distance, zoom) => distance * field / zoom;

export function centredPart(model) {
  for (const [tip, index] of model.held.entries()) {
    if (index === null) continue;
    const dx = model.x + nozzles[tip].x - camera.x;
    const dy = model.y + nozzles[tip].y - camera.y;
    if (Math.hypot(dx, dy) > .001) continue;
    const part = model.board.placements[index];
    const lane = model.board.lanes.find(l => l.type === part.type);
    return { tip, part, lane, angle: model.angles[tip] };
  }
}

export const downHeight = 108;
export function centredFiducial(model) {
  return model.board.fiducials.findIndex(({ x, y }) => Math.hypot(model.x - x, model.y - y) < .001) + 1;
}

// The same CSS-pixel rectangles position the WebGL views and their controls.
// Both origins are measured from the bottom left of the workshop canvas.
export function insetLayout(width, height) {
  const gap = width < 600 ? 6 : 14;
  // Keep the feeds legible on a short phone screen, leaving room for
  // both margins even when the feeder controls take a second row.
  const available = Math.max(0, height - 2 * gap);
  const w = Math.floor(Math.min(270, width * .27, Math.max(86, height * .46), available * 1.5));
  return { gap, w, h: Math.round(w * 2 / 3) };
}

export function cameras(head, housing, model, update) {
  const lens = new PerspectiveCamera(45, 1, .0002, .65);
  const light = new PointLight(0xfff7ed, .0012, .12);

  function draw(renderer, scene, width, height, down) {
    // Each optical centre sits just beyond its cover glass. Screen right
    // is machine +X in both views. Screen up reverses under the nozzles.
    const mount = down ? head : housing;
    const offset = down ? downHeight : lensHeight - 62;
    mount.localToWorld(lens.position.set(0, offset * mm, 0));
    lens.rotation.x = down ? -Math.PI / 2 : Math.PI / 2;
    lens.aspect = width / height;
    const zoom = down ? model.downZoom : model.cameraZoom;
    const tangent = fieldAt(1, zoom) / (2 * Math.min(1, lens.aspect));
    lens.fov = 2 * Math.atan(tangent) * 180 / Math.PI;
    lens.updateProjectionMatrix();
    light.position.copy(lens.position);
    light.intensity = down ? .0024 : .0012;
    scene.add(light);
    try {
      renderer.render(scene, lens);
    } finally {
      scene.remove(light);
    }
  }

  function monitor(renderer, scene, width, height, resize, name) {
    if (!width || !height) return;
    if (resize) renderer.setSize(width, height, false);
    update();
    draw(renderer, scene, width, height, name === 'Down camera');
  }

  const viewport = new Vector4(), scissor = new Vector4(), colour = new Color();
  function renderInsets(renderer, scene, width, height) {
    if (!model.showFeeds) return;
    const { gap, w, h } = insetLayout(width, height);
    if (w < 1 || h < 1) return;
    // Reuse the current scene and frame. Scissoring also confines the
    // colour and depth clears, preserving the main camera and highlights.
    renderer.getViewport(viewport);
    renderer.getScissor(scissor);
    renderer.getClearColor(colour);
    const testing = renderer.getScissorTest(), alpha = renderer.getClearAlpha();
    try {
      renderer.setScissorTest(true);
      renderer.setClearColor(0x101516, 1);
      for (const down of [true, false]) {
        const x = down ? gap : width - w - gap;
        renderer.setViewport(x, gap, w, h);
        renderer.setScissor(x, gap, w, h);
        draw(renderer, scene, w, h, down);
      }
    } finally {
      renderer.setViewport(viewport);
      renderer.setScissor(scissor);
      renderer.setScissorTest(testing);
      renderer.setClearColor(colour, alpha);
    }
  }
  return { monitor, renderInsets };
}
