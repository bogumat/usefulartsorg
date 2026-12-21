import {
  CylinderGeometry, FullScreenQuad, Group, InstancedMesh, Mesh, MeshBasicMaterial, OrbitControls,
  OrthographicCamera, Scene, Vector3,
} from '../rendering/three.js';
import { clamp } from '../mechanics/mechanics.js';

// Match the projection of the physical piece at t=0, including any machine
// pan, rotation and zoom. Orthographic projection needs an explicit scale
// change to make a piece grow as it comes towards the eye.
export function liftPart(pivot, source, workshop, eye, t, target) {
  const centre = source.localToWorld((source.boundingSphere ?? source.geometry.boundingSphere).center.clone()).project(workshop);
  const span = (eye.top - eye.bottom) / eye.zoom;
  const scale = source.getWorldScale(new Vector3()).x * span * workshop.zoom / (workshop.top - workshop.bottom);
  pivot.scale.setScalar(scale + (1 - scale) * t);
  pivot.position.set(centre.x * eye.right / eye.zoom, centre.y * span / 2, 0)
    .multiplyScalar(1 - t).applyQuaternion(eye.quaternion);
  if (target) pivot.position.addScaledVector(target, 1 - t);
  const relative = eye.quaternion.clone().multiply(workshop.quaternion.clone().invert());
  source.getWorldQuaternion(pivot.quaternion).premultiply(relative);
  pivot.quaternion.slerp(relative.identity(), t);
}

// A foreground pass in the workshop canvas shares the cut surfaces and lighting.
// Keep the body in the physics world so even a piece caught mid-fall can settle.
export function createPartInspection(renderer, scene, workshop, redraw, returnToMachine) {
  const foreground = new Scene(), pivot = new Group();
  foreground.environment = scene.environment;
  for (const light of scene.children) if (light.isLight) foreground.add(light.clone());
  foreground.add(pivot);
  const shade = new FullScreenQuad(new MeshBasicMaterial({
    color: 0x020b08, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  }));
  const ring = new Mesh(new CylinderGeometry(1,1,1,96,1,true),
    new MeshBasicMaterial({ color: 0x05af7b, toneMapped: false }));
  ring.rotation.z = Math.PI/2;
  const eye = new OrthographicCamera(-1,1,1,-1,.01,4000);
  eye.position.set(.65, .46, 1).setLength(1500);
  const orbit = new OrbitControls(eye, renderer.domElement);
  orbit.enabled = false;
  orbit.minZoom = .5;
  orbit.maxZoom = 10;
  orbit.addEventListener('change', () => {
    if (orbit.enabled && eye.zoom === orbit.minZoom) returnToMachine();
    else redraw();
  });
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let source, stock, amount = 0, last;
  function release() {
    if (source) source.visible = true;
    ring.removeFromParent();
    pivot.clear();
    source = stock = null;
    amount = 0;
    orbit.enabled = false;
  }
  function section(i) {
    if (!stock?.innerRadius) return;
    const radius = stock.field[i] + .045;
    ring.position.x = i * stock.dx;
    ring.scale.set(radius, (source.boundingSphere ?? source.geometry.boundingSphere).radius * .01, radius);
    redraw();
  }
  return {
    get active() { return !!source; },
    dispose() { orbit.dispose(); },
    show(mesh, piece) {
      release();
      source = mesh;
      stock = piece.stock;
      source.visible = false;
      // An unremoved workpiece can comprise a rim, a cut-out and a changing
      // kerf. Keep their relative transforms and share the current textures.
      const surface = source.isGroup ? source.clone() : source.isInstancedMesh
        ? new InstancedMesh(source.geometry, source.material, 0)
        : new Mesh(source.geometry, source.material);
      if (source.isInstancedMesh) {
        surface.instanceMatrix = source.instanceMatrix;
        surface.instanceColor = source.instanceColor;
        surface.count = source.count;
        surface.boundingSphere = source.boundingSphere;
      }
      surface.visible = true;
      surface.position.copy((source.boundingSphere ?? source.geometry.boundingSphere).center).negate();
      pivot.add(surface);
      if (stock?.innerRadius) {
        surface.add(ring);
        section(Math.round(stock.nx / 2));
      }
      orbit.reset();
      if (stock && !stock.innerRadius) {
        // Start above the engraved face, with a little of the cut edge visible.
        eye.position.set(0, 1, .34).setLength(1500);
        eye.zoom = 1.4;
        orbit.update();
      }
      orbit.enabled = true;
      last = performance.now();
    },
    section,
    close() { orbit.enabled = false; last = performance.now(); },
    // Called after the rig updates the body's current landing pose.
    prepare(now) {
      if (!source) return;
      const step = reducedMotion.matches ? 1 : (now - last) / 340;
      last = now;
      amount = clamp(amount + (orbit.enabled ? step : -step), 0, 1);
      if (!source.parent || (!amount && !orbit.enabled)) { release(); return; }
      source.visible = false;
      const t = amount * amount * (3 - 2 * amount);
      const aspect = workshop.right / workshop.top;
      eye.top = (source.boundingSphere ?? source.geometry.boundingSphere).radius / (.68 * Math.min(aspect, 1));
      eye.right = eye.top * aspect;
      eye.left = -eye.right;
      eye.bottom = -eye.top;
      eye.updateProjectionMatrix();
      liftPart(pivot, source, workshop, eye, t, orbit.target);
      shade.material.opacity = .71 * t;
      ring.visible = t > .96;
      if (amount < 1) redraw();
    },
    draw() {
      const clear = renderer.autoClear;
      try {
        renderer.autoClear = false;
        shade.render(renderer);
        renderer.clearDepth();
        // The foreground uses its own cloned lights and rotating part.
        if (renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
        renderer.render(foreground, eye);
      } finally {
        renderer.autoClear = clear;
      }
    },
  };
}
