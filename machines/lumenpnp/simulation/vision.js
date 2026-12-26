import { PerspectiveCamera, PointLight, Vector3 } from '../../../engine/rendering/three.js';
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

// Render the same scene from just above the physical lens. Looking along
// +Y with +Z at screen top keeps +X right and reverses the board's Y axis.
export function upCamera(housing, model, update) {
  const lens = new PerspectiveCamera(45, 1, .0002, .65);
  lens.position.copy(housing.localToWorld(new Vector3(0, (lensHeight - 62) * mm, 0)));
  lens.rotation.x = Math.PI / 2;
  const light = new PointLight(0xfff7ed, .0012, .12);
  light.position.copy(lens.position);

  return (renderer, scene, width, height, resize) => {
    if (!width || !height) return;
    if (resize) renderer.setSize(width, height, false);
    update();
    lens.aspect = width / height;
    const tangent = fieldAt(1, model.cameraZoom) / (2 * Math.min(1, lens.aspect));
    lens.fov = 2 * Math.atan(tangent) * 180 / Math.PI;
    lens.updateProjectionMatrix();
    scene.add(light);
    try {
      renderer.render(scene, lens);
    } finally {
      scene.remove(light);
    }
  };
}
