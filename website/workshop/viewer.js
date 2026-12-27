import { modelUrl } from '../../engine/rendering/model-assets.js';
import { cacheShadows } from '../../engine/rendering/depth-cache.js';
import { workshopCamera } from '../../engine/rendering/workshop-camera.js';
import { cameraPresets } from '../../engine/rendering/camera-presets.js';
import { acceleratePicking } from '../../engine/interactions/picking.js';
import {
  ACESFilmicToneMapping, Box3, CanvasTexture, DirectionalLight, GLTFLoader, Mesh,
  MeshBasicMaterial, MeshoptDecoder, OrbitControls, OrthographicCamera, PlaneGeometry,
  PCFSoftShadowMap, PMREMGenerator, Raycaster, RoomEnvironment, Scene, Vector2, Vector3, WebGLRenderer,
} from '../../engine/rendering/three.js';
import { createPartInspection } from '../../engine/interactions/part-inspection.js';
import { createPartHandling } from '../../engine/interactions/part-handling.js';
import { sceneContacts } from '../../engine/physics/scene-contacts.js';
import { createHighlights } from '../../engine/interactions/highlights.js';
import { actionHint, controlFor, dominant, interactionFor, pausedInspection, shouldActivate } from '../../engine/interactions/interactions.js';
import { clamp, mm, tau } from '../../engine/mechanics/mechanics.js';

const vector = (...args) => new Vector3(...args);

function floorShadow(base) {
  const bounds = new Box3().setFromObject(base, true);
  const size = bounds.getSize(vector()), centre = bounds.getCenter(vector());
  const image = document.createElement('canvas');
  image.width = image.height = 128;
  const ctx = image.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, '#000e'); gradient.addColorStop(.6, '#0006'); gradient.addColorStop(1, '#0000');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 128, 128);
  const mesh = new Mesh(new PlaneGeometry(size.x * 1.45, size.z * 1.5),
    new MeshBasicMaterial({ map: new CanvasTexture(image), transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(centre.x, bounds.min.y - .001, centre.z);
  return mesh;
}

function workshopLighting(canvas, scene, { laser, shadows, ams }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;
  const room = new RoomEnvironment(), pmrem = new PMREMGenerator(renderer);
  const environment = pmrem.fromScene(room, .035);
  scene.environment = environment.texture;
  room.dispose(); pmrem.dispose();
  const key = new DirectionalLight(0xfff4df, 2.2), rim = new DirectionalLight(0xffdec0, 3.1);
  key.position.set(-4, 6, 4); rim.position.set(4, 4, -3);
  if (laser || shadows) {
    const span = ams ? .47 : shadows ? .29 : .47;
    scene.environmentIntensity = ams ? .76 : shadows ? .57 : .64;
    renderer.toneMappingExposure = ams ? 1.04 : shadows ? .96 : 1.04;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFSoftShadowMap;
    cacheShadows(renderer, scene);
    key.castShadow = true;
    key.shadow.mapSize.set(1536,1536);
    Object.assign(key.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:7.4,far:9.1});
    key.shadow.normalBias = shadows ? .00031 : .0006;
    key.shadow.bias=-.00011;
    key.shadow.camera.updateProjectionMatrix();
    key.intensity=laser ? 3.2 : 2.7;
    rim.intensity = shadows ? 1.25 : 1.8;
    if (shadows) {
      key.target.position.set(0,ams ? .24 : .14,.03);
      scene.add(key.target);
    }
  }
  scene.add(key, rim);
  return { renderer, environment };
}

export async function createViewer(container, machine, actions, bind) {
  const { spec } = machine;
  const canvas = container.querySelector('canvas');
  const scene = new Scene();
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene: model } = await loader.loadAsync(modelUrl(spec.asset));
  // The visitor may have returned to the catalogue while the GLB was in flight.
  if (!container.isConnected) return;
  const rig = bind ? bind(model, machine)
    : { base: model, targets: new Map(), update() { model.updateMatrixWorld(true); } };
  if (rig.targets.size) acceleratePicking(model);
  const { renderer, environment } = workshopLighting(canvas, scene, spec);
  if (spec.shadows) model.traverse(child => {
    if (!child.isMesh || child.isInstancedMesh || child.material.transparent) return;
    child.receiveShadow = true;
    child.castShadow = child.layers.isEnabled(0);
  });
  // The top-mounted reels would shadow the entire open machine.
  if (spec.ams) rig.node('AMS').traverse(child => { child.castShadow = false; });
  const shadow = floorShadow(rig.base);
  scene.add(model, shadow);
  const camera = new OrthographicCamera(-1, 1, 1, -1, .001, 12);
  const controls = new OrbitControls(camera, canvas);
  const highlight = rig.targets.size ? createHighlights(renderer, model, rig.targets) : null;
  const tooltip = container.querySelector('.part-tip');
  const repaint = actions.repaint ?? actions.redraw;
  let hover, held, pointer, pendingPointer, focused, inspection, tap, handling;
  let width, height, current = 'Machine', highlights = true;
  let paused = false, cancelGesture;
  let cabinet = false;
  let monitoring = null;
  const navigation = workshopCamera(camera, controls, cameraMoved);
  function cameraMoved() {
    // A monitor uses a physical lens. A camera gesture resumes
    // the 3D view underneath it, including the gesture that left the feed.
    if (monitoring) {
      monitoring = null;
      actions.view(current);
    }
    clearHover(false);
    repaint();
  }
  const presets = cameraPresets({ machine, rig, scene: model, camera, controls, navigation });
  if (machine.parts) machine.parts.createScene = () =>
    sceneContacts(model,rig.base,machine.parts,() => rig.update());

  let resizePending = false;
  function resize() {
    width = Math.max(1, container.clientWidth);
    height = Math.max(1, container.clientHeight);
    resizePending = true;
    presets.resize(width / height);
    repaint();
  }
  function view(name, focusObject) {
    // Closing a lens over a hand-framed shot preserves the orbit and zoom.
    if (monitoring && current === name && !navigation.following && !focusObject) {
      cameraMoved();
      return;
    }
    // Tool and stock changes request a fresh close-up. Keep a manual
    // composition when already looking at that work area.
    if (!monitoring && !navigation.following && current === name && presets.keepManual) return;
    cancelGesture?.();
    handling?.drop();
    clearHover();
    if (inspection?.active && !controls.enabled) actions.inspect(null);
    const selected = presets.select(name, focusObject, paused);
    monitoring = selected.monitor ? selected.name : null;
    if (monitoring) {
      resizePending = true;
      actions.view(name);
      actions.redraw();
      return;
    }
    current = selected.name;
    cabinet = selected.enclosed;
    shadow.visible = !cabinet;
    resize();
    navigation.sync();
    actions.view(current);
    // A preset may deploy the probe, open doors or change machine variant.
    actions.redraw();
  }

  function clearHover(redraw = true) {
    if (hover && redraw) repaint();
    pendingPointer = pointer = hover = null;
    canvas.style.cursor = '';
    if (tooltip) tooltip.hidden = true;
  }
  function showHint(action, point) {
    const [title, hint] = actionHint(action, current);
    const instruction = !paused ? hint : pausedInspection(action, current)
      ? 'Click to inspect · Drag to orbit' : 'Resume simulation to operate';
    const heading = tooltip.firstElementChild, description = tooltip.lastElementChild;
    if (heading.textContent !== title) heading.textContent = title;
    if (description.textContent !== instruction) description.textContent = instruction;
    tooltip.hidden = false;
    const rect = canvas.getBoundingClientRect();
    const x = point.clientX - rect.left, y = point.clientY - rect.top;
    const w = tooltip.offsetWidth, h = tooltip.offsetHeight;
    const left = x + w + 22 < width ? x + 16 : x - w - 16;
    const top = y > h + 22 ? y - h - 16 : y + 20;
    tooltip.style.transform = 'translate(' + Math.round(clamp(left, 6, width - w - 6)) + 'px,'
      + Math.round(clamp(top, 6, height - h - 6)) + 'px)';
  }
  function queueHover(event) {
    if (inspection?.active || monitoring) return;
    pendingPointer = { clientX: event.clientX, clientY: event.clientY };
    (actions.requestHover ?? repaint)();
  }
  function hoverAt(event) {
    pendingPointer = null;
    const hit = pick(event);
    if (!hit) { clearHover(false); return; }
    if (paused) {
      hover = hit;
      pointer = event;
      canvas.style.cursor = pausedInspection(hit, current) ? 'pointer' : 'grab';
      showHint(hit, pointer);
      return;
    }
    const handler = interactionFor(hit);
    const cursor = handler.cursor?.(hit, current) ?? 'pointer';
    if (handler.quiet?.(hit, current)) {
      clearHover(false);
      canvas.style.cursor = cursor;
      return;
    }
    hover = hit;
    pointer = event;
    canvas.style.cursor = cursor;
    showHint(hit, pointer);
  }

  const ray = new Raycaster(), cursor = new Vector2(), candidates = [], hits = [];
  ray.layers.enable(1);
  function pick(event) {
    if (inspection?.active || monitoring) return;
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(cursor.set((event.clientX - rect.left) / width * 2 - 1, 1 - (event.clientY - rect.top) / height * 2), camera);
    const root = cabinet || current === 'Tools' ? model : rig.base;
    // Keep opaque obstructions and layer-1 handles. Hidden assemblies should
    // never consume triangle tests or intercept a click.
    candidates.length = hits.length = 0;
    root.traverseVisible(object => { if (object.isMesh) candidates.push(object); });
    for (const hit of ray.intersectObjects(candidates, false, hits)) {
      const control = controlFor(hit.object, rig.targets);
      if (!control) return;
      const handler = interactionFor(control);
      if (handler.loose) {
        const local = control.object.worldToLocal(hit.point.clone());
        const point = control.object.parent.worldToLocal(hit.point.clone());
        return { ...control, local, point };
      }
      if (handler.pick) {
        // null passes through a decorative handle. undefined occludes it.
        const action = handler.pick(control, hit, { rig, paused });
        if (action === null) continue;
        return action;
      }
      return control;
    }
  }
  function activate(action) {
    if (paused) {
      const target = pausedInspection(action, current);
      if (target?.piece) actions.inspect(target.piece);
      else if (target?.view) view(target.view, target.focus);
      return;
    }
    interactionFor(action).activate?.(action, { current, view, actions });
    actions.redraw();
  }
  // Operating controls are also in the sidebar. Retain keyboard access to
  // the model-only wheel and dial close-ups without permanent labels.
  for (const action of rig.targets.values()) {
    if (action.kind !== 'axis' && action.kind !== 'speed') continue;
    const button = document.createElement('button');
    button.className = 'inspect-control';
    button.textContent = 'Inspect ' + actionHint(action)[0];
    button.addEventListener('focus', () => { clearHover(); focused = action; repaint(); });
    button.addEventListener('blur', () => { focused = null; repaint(); });
    button.addEventListener('click', () => { button.blur(); activate(action); });
    container.append(button);
  }
  // Project a millimetre of travel through the current orthographic camera.
  // The displacement follows the ways even after orbiting or zooming.
  function slideProjection(slide) {
    const { node, axis, sign } = slide.spec.travel ?? slide.spec.slide;
    const body = rig.node(node);
    const start = body.position.clone(), end = start.clone();
    end[axis] += sign * mm;
    body.parent.localToWorld(start).project(camera);
    body.parent.localToWorld(end).project(camera);
    const x = (end.x - start.x) * width / 2, y = (start.y - end.y) * height / 2;
    const lengthSq = x * x + y * y;
    return (dx, dy) => lengthSq < .01 ? dx : (dx * x + dy * y) / lengthSq;
  }
  // Project the two table directions through the current camera. Near a
  // side view use the screen bearing instead of dividing by a vanishing depth.
  function planeDrag([x,z],move,slot=false) {
    const scale=(camera.top-camera.bottom)/(camera.zoom*height*mm);
    const screen=(a,b)=>rig.base.localToWorld(vector(a*mm,0,b*mm)).project(camera);
    const p=screen(0,0), u=screen(1,0).sub(p), v=screen(0,1).sub(p);
    const det=u.x*v.y-u.y*v.x;
    if(slot) {
      const a=u.x*width/2, b=u.y*height/2, length=a*a+b*b;
      return (dx,dy)=>move(x+(length<.01 ? dx*scale : (a*dx+b*dy)/length));
    }
    if(Math.abs(det)<.1*4/(width*height*scale*scale)) {
      const angle=Math.atan2(v.x,u.x), c=Math.cos(angle)*scale, s=Math.sin(angle)*scale;
      return (dx,dy)=>move(x+c*dx+s*dy,z+s*dx-c*dy);
    }
    return (dx,dy)=>{
      const a=dx*2/width, b=dy*2/height;
      move(x+(a*v.y-b*v.x)/det,z+(b*u.x-a*u.y)/det);
    };
  }
  // A tangential drag follows the wheel. Dragging the hub instead uses
  // linear travel, with the machine choosing the pitch or dial sweep.
  function dialGesture(action, startX, startY, axis, apply, offset) {
    const rect = canvas.getBoundingClientRect();
    const point = action.object.localToWorld(vector(0, 0, offset)).project(camera);
    const centreX = rect.left + (1 + point.x) * width / 2;
    const centreY = rect.top + (1 - point.y) * height / 2;
    const radius = Math.hypot(startX - centreX, startY - centreY);
    const normal = vector();
    normal[axis] = 1;
    const facing = normal.transformDirection(action.object.matrixWorld).dot(camera.getWorldDirection(vector())) > 0 ? -1 : 1;
    let turn, total = 0, previous = Math.atan2(startY - centreY, startX - centreX);
    return (dx, dy, event) => {
      const angle = Math.atan2(event.clientY - centreY, event.clientX - centreX);
      total += Math.atan2(Math.sin(angle - previous), Math.cos(angle - previous));
      previous = angle;
      turn ??= radius > 9 && Math.abs(total) * radius > (current === 'Detail' || offset ? .56 : .81) * Math.hypot(dx, dy);
      apply(turn ? total * facing : null, dominant(dx, dy), event);
    };
  }
  function start(event, action) {
    if (cancelGesture || !action || !event.isPrimary || event.button !== 0) return;
    if (paused) {
      // Let OrbitControls receive the entire gesture, even over a handwheel.
      if (event.pointerType === 'touch') showHint(action, event);
      tap = { event, action };
      return;
    }
    const el = event.currentTarget, handler = interactionFor(action);
    const { loose, orbit, rotary } = handler;
    if (handler.blocked?.(action)) return;
    // A click target may allow orbiting over it. For touch, always let
    // OrbitControls register the first finger in case a pinch follows.
    const touch = event.pointerType === 'touch';
    if (!orbit) {
      if (!touch) event.stopImmediatePropagation();
      event.preventDefault();
      held = action;
    }
    if (touch && !handler.quiet?.(action, current)) showHint(action, event);
    actions.redraw();
    const startX = event.clientX, startY = event.clientY;
    let moved = false, holdTriggered = false, planar = false;
    const drag = handler.drag?.(action, {
      rig, camera, width, height, slideProjection,
      mmPerPixel: (camera.top - camera.bottom) / (camera.zoom * height * mm),
      planeDrag: (...args) => { planar = true; return planeDrag(...args); },
      dialDrag: (axis, apply, offset = 0) => dialGesture(action, startX, startY, axis, apply, offset),
    });
    const hold = handler.hold?.(action);
    const holdTimer = hold ? setTimeout(() => {
      if (moved) return;
      holdTriggered = true;
      hold();
      actions.redraw();
    }, 650) : null;
    el.setPointerCapture(event.pointerId);

    const move = e => {
      if (e.pointerId !== event.pointerId) return;
      if (!orbit && e.type === 'pointermove') e.stopImmediatePropagation();
      const dx = e.clientX - startX, dy = startY - e.clientY;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      if (!moved) {
        clearHover();
        if (loose) {
          handling ??= createPartHandling(machine,rig,scene,camera,canvas);
          handling.grab(action);
        }
        if (planar) canvas.style.cursor = handler.dragCursor?.(action) ?? 'grabbing';
      }
      moved = true;
      if (loose) handling?.move(dx, dy);
      else drag?.(dx, dy, e);
      actions.redraw();
    };
    function finish(released) {
      cancelGesture = null;
      if (loose) handling?.drop(released);
      handler.finish?.(action, released);
      held = null;
      clearHover();
      actions.redraw();
      el.removeEventListener('pointerdown', end, true);
      el.removeEventListener('pointermove', move, true);
      el.removeEventListener('pointerup', end, true);
      el.removeEventListener('pointercancel', end, true);
      el.removeEventListener('lostpointercapture', end);
      clearTimeout(holdTimer);
    }
    const end = e => {
      if (e.type === 'pointerdown') {
        if (e.pointerType !== 'touch' || e.pointerId === event.pointerId) return;
      } else if (e.pointerId !== event.pointerId) return;
      if ((planar || loose) && e.type === 'pointerup' && (moved || Math.hypot(e.clientX-startX,e.clientY-startY)>=3)) move(e);
      finish(e.type === 'pointerup');
      if (!holdTriggered && shouldActivate(event, e, moved)) activate(action);
      if (e.type === 'pointerup' && e.pointerType !== 'touch' && (moved || (!rotary && !orbit))) queueHover(e);
    };
    cancelGesture = () => {
      finish(false);
      // OrbitControls owns capture for touches and orbit gestures.
      if (!touch && !orbit && el.hasPointerCapture(event.pointerId)) {
        el.releasePointerCapture(event.pointerId);
      }
    };
    if (touch) el.addEventListener('pointerdown', end, true);
    el.addEventListener('pointermove', move, true);
    el.addEventListener('pointerup', end, true);
    el.addEventListener('pointercancel', end, true);
    el.addEventListener('lostpointercapture', end);
  }
  canvas.addEventListener('pointerdown', e => {
    pendingPointer = null;
    tap = null;
    if (inspection?.active) {
      if (!controls.enabled && e.isPrimary && e.button === 0) tap = { event: e };
      return;
    }
    start(e, pick(e));
  }, true);
  canvas.addEventListener('pointerup', e => {
    if (tap?.event.pointerId === e.pointerId && shouldActivate(tap.event, e, false)) {
      if (tap.action) activate(tap.action);
      else actions.inspect(null);
    }
    if (paused && e.pointerType === 'touch') clearHover();
    tap = null;
  });
  canvas.addEventListener('pointercancel', () => { tap = null; });
  canvas.addEventListener('pointermove', e => {
    if (tap && Math.hypot(e.clientX - tap.event.clientX, e.clientY - tap.event.clientY) > 3) tap = null;
    if (!e.buttons && e.pointerType !== 'touch' && highlight) queueHover(e);
  });
  canvas.addEventListener('pointerleave', () => clearHover());
  container.addEventListener('wheel', e => {
    // At a zoom limit OrbitControls won't emit a change event.
    if (monitoring) { cameraMoved(); return; }
    // A trackpad pinch must zoom even over a handwheel or LCD.
    if (paused || e.ctrlKey || e.altKey) return;
    if (handling?.dragging) {
      e.stopPropagation(); e.preventDefault();
      handling.lift(-clamp(e.deltaY * (e.deltaMode ? 4 : .16), -16, 16));
      actions.redraw();
      return;
    }
    const hit = pick(e);
    if (!hit || !interactionFor(hit).wheel?.(hit, e, current)) return;
    e.stopPropagation();
    e.preventDefault();
    actions.redraw();
  }, { capture: true, passive: false });

  view('Fit');
  function cancelInput() {
    tap = null;
    cancelGesture?.();
    handling?.drop();
    clearHover();
    repaint();
  }
  window.addEventListener('blur', cancelInput);
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  return {
    view,
    dispose() {
      cancelGesture?.();
      handling?.drop();
      observer.disconnect();
      window.removeEventListener('blur', cancelInput);
      inspection?.dispose();
      highlight?.dispose();
      controls.dispose();
      environment.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
    inspect(part) {
      cancelGesture?.();
      handling?.drop();
      clearHover();
      tap = null;
      if (part) {
        if (monitoring) view('Machine');
        inspection ??= createPartInspection(renderer, scene, camera, repaint, () => actions.inspect(null));
        if (part.live) rig.update();
        inspection.show(rig.partMesh(part), part);
      } else inspection.close();
      controls.enabled = !part;
      actions.redraw();
    },
    section(i) { inspection?.section(i); },
    setPaused(value) {
      if (paused === value) return;
      paused = value;
      cancelInput();
    },
    setHighlights(value) { highlights = value; repaint(); },
    zoom(factor) {
      if (controls.enabled) navigation.zoom(factor);
    },
    render(hoverOnly = false) {
      if (hoverOnly) {
        // No model or camera changes. Moving a tooltip within the same
        // control (or over empty space) requires no WebGL draw at all.
        if (!pendingPointer || held) return;
        const previous = hover?.object;
        hoverAt(pendingPointer);
        if (previous === hover?.object) return;
      }
      if (monitoring) {
        rig.monitor(renderer, scene, width, height, resizePending, monitoring);
        resizePending = false;
        return;
      }
      // Resizing clears WebGL. Do it in the same frame as the next draw,
      // so a sliding sidebar never leaves a blank canvas between frames.
      if (resizePending) {
        renderer.setSize(width, height, false);
        resizePending = false;
      }
      rig.update();
      presets.update(held);
      camera.updateMatrixWorld();
      if (machine.parts?.items.length || machine.sheetMoving || machine.sheetOff || current === 'Purges') handling ??= createPartHandling(machine,rig,scene,camera,canvas);
      handling?.update(cabinet, current === 'Purges');
      inspection?.prepare(performance.now());
      renderer.render(scene, camera);
      if (inspection?.active) {
        inspection.draw();
        return;
      }
      // Use the final pose, even if the control moved under a still pointer.
      if (!hoverOnly && !held && (pendingPointer || pointer)) hoverAt(pendingPointer ?? pointer);
      if (highlight) highlight(camera, highlights, held || hover || focused);
      rig.renderInsets?.(renderer, scene, width, height);
    },
  };
}
