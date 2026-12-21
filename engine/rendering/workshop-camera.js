import { Vector3 } from './three.js';
import { clamp } from '../mechanics/mechanics.js';

// Zoom is measured against the machine's span on the shorter canvas edge.
// A preset chooses a starting magnification, never a new range of travel.
export function workshopCamera(camera, controls, onNavigate) {
  const centre = new Vector3(), shift = new Vector3();
  let span, offset, previousZoom, settingView = false, following = true;
  controls.minZoom = .28;
  controls.zoomToCursor = true;

  function navigate() {
    if (settingView) return;
    following = false;
    // At wide angles, ease out of cursor-centred zoom so even a scroll
    // near the edge of the canvas can bring the entire machine back in.
    const from = Math.min(previousZoom, 1);
    if (camera.zoom < from) {
      const amount = (from - camera.zoom) / (from - controls.minZoom);
      shift.subVectors(centre, controls.target).multiplyScalar(amount);
      camera.position.add(shift);
      controls.target.add(shift);
      camera.updateMatrixWorld();
    }
    previousZoom = camera.zoom;
    onNavigate();
  }
  controls.addEventListener('change', navigate);

  return {
    get following() { return following; },
    preset(frame, overview) {
      if (overview) {
        centre.copy(controls.target);
        span = Math.max(frame.x, frame.y, frame.z);
        // Keep even the nozzle and dial details accessible from any preset.
        controls.maxZoom = Math.max(18, span / .0025);
      }
      following = true;
      offset = 0;
    },
    project(aspect, frame, lid, gap) {
      const height = span / Math.min(aspect, 1);
      camera.top = height / 2;
      camera.bottom = -camera.top;
      camera.right = camera.top * aspect;
      camera.left = -camera.right;
      if (following) {
        const fit = Math.max(frame.y + lid, frame.x / aspect, gap ? gap + .145 : 0);
        camera.zoom = clamp(height / fit, controls.minZoom, controls.maxZoom);
        // Centre the orbit pivot as well as the picture when the lid or bed moves.
        const next = (lid - gap) / 2;
        shift.set(0, next - offset, 0).applyQuaternion(camera.quaternion);
        controls.target.add(shift);
        camera.position.add(shift);
        offset = next;
      }
      previousZoom = camera.zoom;
      camera.updateProjectionMatrix();
    },
    sync() {
      settingView = true;
      controls.update();
      settingView = false;
    },
    zoom(factor) {
      camera.zoom = clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom);
      camera.updateProjectionMatrix();
      navigate();
    },
  };
}
