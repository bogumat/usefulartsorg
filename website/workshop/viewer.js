import { modelUrl } from '../../engine/rendering/model-assets.js';
import { cacheShadows } from '../../engine/rendering/depth-cache.js';
import { workshopCamera } from '../../engine/rendering/workshop-camera.js';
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
import { actionHint, controlFor, pausedInspection, shouldActivate } from '../../engine/interactions/interactions.js';
import { clamp, mm, tau } from '../../engine/mechanics/mechanics.js';

const vector = (...args) => new Vector3(...args);
const degrees = angle => tau * angle / 360;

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
  let width, height, framing, current = 'Machine', highlights = true;
  let paused = false, cancelGesture;
  let cabinet = false;
  let monitoring = false;
  const navigation = workshopCamera(camera, controls, cameraMoved);
  function cameraMoved() {
    // The chamber feed is a physical fixed lens. A camera gesture resumes
    // the 3D view underneath it, including the gesture that left the feed.
    if (monitoring) {
      monitoring = false;
      actions.view(current);
    }
    clearHover(false);
    repaint();
  }
  const tablePosition = vector(), delta = vector();
  let trackedTable;
  if (machine.parts) machine.parts.createScene = () =>
    sceneContacts(model,rig.base,machine.parts,() => rig.update());

  // Compute the tight bounds in view space once per preset, not per frame.
  function projectedBounds(cabinet) {
    const bounds = new Box3(), point = vector();
    const inverse = camera.quaternion.clone().invert();
    function expand(child) {
      if (!child.isMesh || child.isInstancedMesh) return;
      const attr = child.geometry.attributes.position;
      for (let i = 0; i < attr.count; i++) {
        point.fromBufferAttribute(attr, i).applyMatrix4(child.matrixWorld).applyQuaternion(inverse);
        bounds.expandByPoint(point);
      }
    }
    if (cabinet) {
      // The doors are widest when open, but swing towards the camera midway.
      rig.update(1);
      model.traverseVisible(expand);
      rig.update(.5);
      for (const panel of spec.enclosure.panels) rig.node(panel.links[0].node).traverseVisible(expand);
      rig.update();
    } else {
      if (machine.ams) rig.update(0);
      rig.base.traverseVisible(expand);
      if (machine.ams) rig.update();
    }
    return { centre: bounds.getCenter(vector()).applyQuaternion(camera.quaternion), size: bounds.getSize(vector()) };
  }
  // Extend the top edge as the AMS opens, leaving the feet in frame.
  const lidLift = () => current === 'Machine' && machine.ams ? .185 * machine.lid.value : 0;
  const printGap = () => current === 'Print view' ? machine.axes.Z.position * mm : 0;
  let lidHeight, gap, workWidth;
  function project() {
    if (current === 'Work view') {
      workWidth = machine.sheets.length>1 ? 500 : machine.blank.length;
      framing = vector((workWidth+40)*mm, (machine.sheets.length>1 ? 550 : machine.blank.width+50)*mm);
    }
    lidHeight = lidLift();
    gap = printGap();
    navigation.project(width / height, framing, lidHeight, gap);
  }
  let resizePending = false;
  function resize() {
    width = Math.max(1, container.clientWidth);
    height = Math.max(1, container.clientHeight);
    resizePending = true;
    project();
    repaint();
  }
  function view(name, focusObject) {
    // Tool and stock changes request a fresh close-up. Keep a manual
    // composition when already looking at that work area.
    if (!monitoring && !navigation.following && current === name &&
        (name === 'Cut view' || name === 'Work view')) return;
    cancelGesture?.();
    handling?.drop();
    clearHover();
    if (inspection?.active && !controls.enabled) actions.inspect(null);
    monitoring = name === 'Camera';
    if (monitoring) {
      resizePending = true;
      actions.view(name);
      actions.redraw();
      return;
    }
    // Camera presets leave the selected assembly in place. The rack can
    // also be inspected temporarily when the cabinet is switched off.
    const overview = machine.cabinet ? 'Cabinet' : 'Machine';
    if (name === 'Park') {
      if (!paused) machine.gauge.reset();
      name = 'Fit';
    }
    if (name === 'Gauge' && !paused) machine.gauge.deploy(machine.stock);
    if (name === 'Fit') name = overview;
    current = name;
    trackedTable = null;
    cabinet = !!machine.cabinet || (name === 'Tools' && !!spec.enclosure);
    rig.showCabinet?.(cabinet, { rack: name === 'Tools', closeUp: name !== overview });
    shadow.visible = !cabinet;
    rig.update();
    const cut = name === 'Cut view';
    const angles = { Gauge: spec.gauge?.camera, Tools: spec.toolRack?.camera, Front: [0, 0], Right: [90, 0], Top: [0, 89.95], Cabinet: spec.enclosure?.camera, 'Cut view': spec.process?.cutAngles, 'Print view': [9, 8], Display: [0,25], Rear: [166,10] };
    if (machine.cnc && spec.cnc.controller) {
      angles.Controller = [spec.cnc.controller.yaw + 11, 38];
      angles.Machine = spec.cnc.controller.overview;
      angles['Cut view'] = [4, 52];
    }
    angles['Work view'] = [0, 67];
    angles.Head = [32,19];
    angles.Nozzle = [-4, 15];
    angles.Purges = [165, 39];
    if (spec.ams) {
      const z = machine.axes.Z.position;
      angles.Toolhead = [-5, machine.sheetOff ? -4 : -Math.min(4,z/5)];
      angles.Plate = [4, z < 115 && !machine.sheetOff ? 13 : 29];
    }
    angles.Bench = spec.ams ? [10, 23] : [6, 62];
    const [az, el] = (angles[name] ?? spec.camera).map(degrees);
    const direction = vector(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    if (focusObject) {
      // Look towards the face of each dial, with a small oblique angle for depth.
      const component = rig.targets.get(focusObject).component.spec;
      const outward = vector();
      outward[(component.wheel ?? component.dial).axis] = 1;
      outward.transformDirection(focusObject.matrixWorld);
      // Approach the quill from further forward to clear the folded door.
      direction.multiplyScalar(cabinet ? .65 : .30).add(outward).normalize();
    }
    camera.position.copy(direction);
    camera.lookAt(0, 0, 0);
    if (spec.laser && name === 'Work view') {
      const [x,z] = machine.sheets.length===1 ? machine.sheet.position : [0,0];
      controls.target.set(x*mm, machine.surface*mm, (spec.laser.centreZ+z)*mm);

    } else if (spec.laser && name === 'Head') {
      trackedTable = rig.node('Diode40W');
      trackedTable.getWorldPosition(tablePosition);
      controls.target.copy(tablePosition).add(vector(0,.06,0));
      framing = vector(.23,.238);
    } else if (spec.laser && name === 'Bench') {
      controls.target.set(0,.042,.14);
      framing = vector(.94,.925);
    } else if (name === 'Bench') {
      const centre = spec.ams ? vector(0,.118,.195) : spec.cnc ? vector(.055,.03,.12) : vector(0,.03,.055);
      controls.target.copy(rig.base.localToWorld(centre));
      framing = spec.ams ? vector(1.22,.71) : spec.cnc ? vector(.935,.73) : vector(.746,.515);
    } else if (name === 'Display') {
      controls.target.copy(rig.node('Display').getWorldPosition(vector()));
      framing = vector(.155,.075);
    } else if (name === 'Purges') {
      controls.target.set(-.064,.010,-.301);
      framing = vector(.145,.112);
    } else if (name === 'Rear') {
      controls.target.set(0,.229,-.19);
      framing = vector(.47,.51);
    } else if (name === 'Toolhead' || name === 'Plate') {
      const head = name === 'Toolhead';
      trackedTable = rig.node(head ? 'ServiceFocus' : 'SteelSheet');
      trackedTable.getWorldPosition(tablePosition);
      controls.target.copy(tablePosition);
      if (!head) controls.target.y += .019;
      framing = head ? vector(.195,.122) : vector(.355,.25);
    } else if (name === 'Print view') {
      controls.target.set(0, .334, .015);
      framing = vector(.204, .185);
    } else if (name === 'Nozzle') {
      trackedTable = rig.node('Toolhead');
      trackedTable.getWorldPosition(tablePosition);
      controls.target.copy(tablePosition).add(vector(0,-.011,0));
      framing = vector(.058,.05);
    } else if (name === 'Gauge') {
      controls.target.copy(rig.base.localToWorld(vector(...spec.gauge.focus).multiplyScalar(mm)));
      framing = vector(...spec.gauge.frame).multiplyScalar(mm);
    } else if (name === 'Tools') {
      controls.target.copy(rig.node(spec.toolRack.node).localToWorld(vector(...spec.toolRack.focus).multiplyScalar(mm)));
      framing = vector(...(spec.toolRack.frame ?? [108,234])).multiplyScalar(mm);
    } else if (name === 'Controller') {
      const face = rig.node('Controller face');
      controls.target.copy(face.localToWorld(vector(19, 1, 0)));
      framing = vector(.29, .213);
    } else if (cut || focusObject) {
      const focus = spec.process.focus(machine.workpiece ?? machine.blank, machine.setup);
      const centre = focusObject ? focusObject.getWorldPosition(vector()) :
        rig.node(focus.node).localToWorld(vector(...focus.offset).multiplyScalar(mm));
      controls.target.copy(centre);
      framing = focusObject ? vector(.107, .092) : vector(focus.span * mm, .128);
      if (cut && machine.cnc) {
        trackedTable = rig.node(focus.node);
        trackedTable.getWorldPosition(tablePosition);
        framing = vector(machine.blank.length + 42, machine.blank.width + 40).multiplyScalar(mm);
      }
      if (cut && machine.setup && machine.fixture.target > 0) {
        controls.target.copy(rig.node(focus.node).localToWorld(vector(0, machine.blank.height*mm, 0)));
        framing = vector(.35,.19);
      }
    } else {
      const { centre, size } = projectedBounds(cabinet);
      controls.target.copy(centre);
      framing = size.multiplyScalar(cabinet || spec.ams || spec.laser ? 1.12 : 1.27);
    }
    camera.position.copy(controls.target).addScaledVector(direction, 2);
    navigation.preset(framing, name === overview);
    resize();
    navigation.sync();
    actions.view(name);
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
    if (current==='Display' && ['lcd','display','printerKey'].includes(hit.kind)) {
      clearHover(false);
      canvas.style.cursor=hit.kind==='display'?'zoom-out':'pointer';
      return;
    }
    if (hit.kind === 'controller' && current === 'Controller') {
      clearHover(false);
      canvas.style.cursor = 'zoom-out';
      return;
    }
    if (hit.kind === 'cncScreen' && current === 'Controller') {
      clearHover(false);
      canvas.style.cursor = machine.usb.locked ? 'default' : 'pointer';
      return;
    }
    hover = hit;
    pointer = event;
    const { kind, component } = hit;
    canvas.style.cursor = kind === 'part' || kind === 'workpiece' || kind === 'purge' ? 'grab'
      : kind === 'block' ? machine.canPosition ? 'grab' : 'not-allowed'
      : hit.stud ? machine.canPosition ? 'ew-resize' : 'pointer'
      : ['usbStick','usbPort','cncScreen'].includes(kind) ? component.locked ? 'not-allowed' : 'pointer'
      : kind === 'slide' && !component.released ? 'not-allowed'
      : kind === 'indicator' || kind === 'arm' ? 'move'
      : kind === 'sheet' && machine.sheetError ? 'not-allowed'
      : ['sheet','cover','mains','lamp','camera'].includes(kind) ? 'pointer'
      : kind === 'collar' || kind === 'probe' || kind === 'plate' ? 'ns-resize'
      : kind === 'travel' ? component.spec.id === 'Z' ? 'ns-resize' : 'move'
      : kind === 'laserControl' || kind === 'power' || kind === 'bolt' || ['controller', 'display', 'lcd', 'printerKey', 'attachment', 'bit', 'cutter', 'millBit', 'millRack', 'spool'].includes(kind) ? 'pointer'
      : kind === 'panel' && component.spec.drag[1] ? 'ns-resize' : 'ew-resize';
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
      if (control?.kind === 'sheet' && !machine.sheetOff && control.object.name === 'Coating')
        return machine.motionLocked ? undefined : rig.targets.get(rig.node('Bed'));
      if (!paused && control?.kind === 'travel' && machine.motionLocked) return;
      if (control?.kind === 'part' || control?.kind === 'purge') {
        const local = control.object.worldToLocal(hit.point.clone());
        const point = control.object.parent.worldToLocal(hit.point.clone());
        return { ...control, local, point };
      }
      if (!paused && control?.kind === 'travel' && (machine.printing || (spec.laser && !machine.adjustable &&
        !(machine.focusLoose && control.component===machine.axes.X)))) return;
      if (control?.kind === 'plate' && !machine.canFlex) continue;
      // Resolve a click in the switch's own coordinates so orbiting the
      // camera or tilting the rocker never swaps its two ends.
      if (control?.kind === 'lcd') return {...control,x:192*hit.uv.x,y:64*(1-hit.uv.y)};
      if (control?.kind === 'cncScreen') return {...control,x:204*hit.uv.x,y:108*(1-hit.uv.y)};
      if (control?.kind === 'printerKey') {
        let {key}=control.component;
        if (key==='Pad') {
          const pt=rig.node('Display').worldToLocal(hit.point);
          const dx=pt.x/mm-36.4,dy=pt.y/mm;
          key=Math.abs(dx)>Math.abs(dy) ? dx>0?'Right':'Left' : dy>0?'Up':'Down';
        }
        return {...control,key};
      }
      const contact = control?.kind === 'power' && control.component.spec.power.contact;
      if (contact) return { ...control, mode: contact(control.object.worldToLocal(hit.point)) };
      return control;
    }
  }
  function activate(action) {
    const { kind, component } = action;
    if (paused) {
      const target = pausedInspection(action, current);
      if (target?.piece) actions.inspect(target.piece);
      else if (target?.view) view(target.view, target.focus);
      return;
    }
    if (kind === 'part' || kind === 'purge') actions.inspect(component);
    else if (kind === 'workpiece') {
      const selected = machine.sheet === component;
      machine.sheet = component;
      if (selected && !machine.running) actions.inspect(machine.onBed);
    }
    else if (kind === 'block') return;
    else if (kind === 'camera') view('Camera');
    else if (kind === 'mains') machine.switchPower();
    else if (kind === 'lamp' && machine.powered) machine.lamp = !machine.lamp;
    else if (kind === 'cover') {
      machine.toggleCover();
      if (current !== 'Toolhead') view('Toolhead');
    }
    else if (kind === 'sheet' || kind === 'plate') {
      if (!machine.sheetError) {
        machine.toggleSheet();
        if (current !== 'Plate') view('Plate');
      } else if (kind === 'plate') view('Print view');
    }
    else if (kind==='lcd' && current==='Display') machine.panel.tap(action.x,action.y);
    else if (kind==='display' || kind==='lcd') view(current==='Display'?'Fit':'Display');
    else if (kind==='printerKey') {
      if (current!=='Display') view('Display');
      machine.panel.press(action.key);
    }
    else if (kind === 'laserControl') component.activate(view,current);
    else if (kind === 'travel') {
      const target=spec.laser?'Head':'Print view';
      view(current===target?'Fit':target);
    }
    else if (kind === 'spool') machine.slot = component.index;
    else if (kind === 'controller') view(current === 'Controller' ? 'Fit' : 'Controller');
    else if (kind === 'usbStick' || kind === 'usbPort') component.toggle();
    else if (kind === 'cncScreen') {
      if (current !== 'Controller') {
        view('Controller');
        if (component.mounted && component.page === null) component.tap(0,0,actions.upload);
      } else component.tap(action.x,action.y,actions.upload);
    }
    else if (kind === 'encoder') view('Controller');
    else if (kind === 'power') actions.power(component, action.mode);
    else if (kind === 'bolt') machine.toggleClamp(component);
    else if (component === machine.gauge) {
      if (current !== 'Gauge') view('Gauge');
      else if (kind === 'indicator') component.zero(machine.stock);
      else if (kind !== 'collar') component.toggleProbe(machine.stock);
    }
    else if (kind === 'bit') machine.selectBit(component.slide, component.spec);
    else if (kind === 'millRack') view(current === 'Tools' ? 'Fit' : 'Tools');
    else if (kind === 'cutter' || kind === 'millBit') machine.selectCutter(component.spec);
    else if (kind === 'attachment') machine.toggleAttachment(component.slide, component.spec);
    else if (kind === 'slide') machine.moveSlide(component, component.position);
    else if (kind === 'panel') component.set(component.target > .5 ? 0 : 1, true);
    else if (kind === 'grip') machine.setFixture(component.target > 0 ? 0 : 1, true);
    else view('Detail', action.object);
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
  // Resolve a pointer drag in the vertical plane through the spindle.
  // Use the projected axes for an edge-on view where the plane collapses.
  function gaugeDrag(gauge, kind) {
    const screen = (x,y) => rig.base.localToWorld(vector(x*mm, y*mm, 0)).project(camera);
    const origin = screen(0,0);
    const u = screen(1,0).sub(origin), v = screen(0,1).sub(origin);
    const det = u.x*v.y - u.y*v.x;
    let start, horizontal;
    return (dx, dy) => {
      if (!start) {
        gauge.deploy(machine.stock);
        start = { station: gauge.station, height: gauge.height, collar: gauge.collar };
        horizontal = Math.abs(dx) > Math.abs(dy);
      }
      const a = dx*2/width, b = dy*2/height;
      const scale = (camera.top - camera.bottom) / (height*camera.zoom*mm);
      const edge = Math.abs(det) < .1 * (2 / (height*scale)) ** 2;
      const x = edge ? dx*scale : (a*v.y - b*v.x)/det;
      const y = edge ? dy*scale : (b*u.x - a*u.y)/det;
      if (kind === 'collar') gauge.setCollar(start.collar + y);
      else {
        // Keep the preload stable when sweeping the face sideways.
        const traverse = kind === 'arm' || (kind === 'indicator' && horizontal);
        const lift = kind === 'arm' || !traverse;
        gauge.move(machine.stock, start.station + (traverse ? x : 0), start.height + (lift ? y : 0));
      }
    };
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
  function planarControl({kind,component,stud,laser}) {
    if (spec.ams && !machine.motionLocked && (kind === 'cover' || (kind === 'travel' && component === machine.axes.X))) {
      const { X, Y } = machine.axes;
      return planeDrag([X.position,-Y.position], (x,z) => {
        machine.move('X',x);
        machine.move('Y',-z);
      });
    }
    if(kind==='workpiece') return planeDrag(component.position,(x,z)=>machine.moveSheet(component,x,z));
    if(kind==='block') return planeDrag([machine.setup.x,machine.setup.z],(x,z)=>machine.moveStock(x,z));
    if(stud) return planeDrag([stud.x,stud.z],x=>machine.moveStepClamp(stud,x),true);
    if(laser && component===machine.axes.X) {
      if(!machine.focusLoose) return planeDrag(machine.pointer,(x,y)=>machine.aim([x,y]));
      const lift=machine.settings.lift, scale=(camera.top-camera.bottom)/(camera.zoom*height*mm);
      return (_,dy)=>machine.setLift(lift+dy*scale);
    }
  }
  function start(event, action) {
    if (cancelGesture || !action || !event.isPrimary || event.button !== 0) return;
    if (paused) {
      // Let OrbitControls receive the entire gesture, even over a handwheel.
      if (event.pointerType === 'touch') showHint(action, event);
      tap = { event, action };
      return;
    }
    const el = event.currentTarget, { kind, component } = action;
    const loose = kind === 'part' || kind === 'purge';
    if (kind === 'block' && !machine.canPosition) return;
    // The case can be clicked to inspect, or dragged to orbit as usual.
    // Let OrbitControls register the first touch even on a control. Its
    // single-finger moves are intercepted below until a pinch starts.
    const touch = event.pointerType === 'touch';
    if (kind !== 'controller') {
      if (!touch) event.stopImmediatePropagation();
      event.preventDefault();
      held = action;
    }
    if (current!=='Display' && kind !== 'cncScreen' && touch) showHint(action, event);
    actions.redraw();
    const startX = event.clientX, startY = event.clientY;
    const initial = component.position ?? component.value ?? component.target;
    const dragPlane = planarControl(action);
    const dragGauge = component === machine.gauge && gaugeDrag(component, kind);
    const swivel = component.spec?.angular ? component : kind === 'cutter' &&
      machine.tool === component.spec && machine.slides.post?.released ? machine.slides.post : null;
    const slideDelta = !swivel && ['slide', 'bolt', 'travel'].includes(kind) ? slideProjection(component) : null;
    const angleAtStart = swivel?.position;
    // A tangential motion around the rim turns the wheel through the actual
    // swept angle. A drag from the hub uses linear travel.
    const rotary = kind === 'axis' || kind === 'speed' || kind === 'encoder';
    let turn, centreX, centreY, radius, previous, total = 0, facing = 1;
    if (rotary) {
      const rect = canvas.getBoundingClientRect();
      const point = action.object.localToWorld(vector(0,0,kind === 'encoder' ? 13 : 0)).project(camera);
      centreX = rect.left + (1 + point.x) * width / 2;
      centreY = rect.top + (1 - point.y) * height / 2;
      radius = Math.hypot(startX - centreX, startY - centreY);
      previous = Math.atan2(startY - centreY, startX - centreX);
      const normal = vector();
      normal[kind === 'encoder' ? 'z' : (component.spec.wheel ?? component.spec.dial).axis] = 1;
      facing = normal.transformDirection(action.object.matrixWorld).dot(camera.getWorldDirection(vector())) > 0 ? -1 : 1;
    }
    let moved = false, heldToStop = false;
    const holdTimer=kind==='laserControl' && component.hold && machine.locked ? setTimeout(()=>{
      if(moved) return;
      heldToStop=true;
      component.hold();
      actions.redraw();
    },650) : null;
    el.setPointerCapture(event.pointerId);

    const move = e => {
      if (e.pointerId !== event.pointerId) return;
      if (kind !== 'controller' && e.type === 'pointermove') e.stopImmediatePropagation();
      const dx = e.clientX - startX, dy = startY - e.clientY;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      if (!moved) {
        clearHover();
        if (loose) {
          handling ??= createPartHandling(machine,rig,scene,camera,canvas);
          handling.grab(action);
        }
        if (dragPlane) canvas.style.cursor = action.stud && !machine.canPosition ? 'not-allowed' : 'grabbing';
      }
      moved = true;
      const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy;
      if (rotary) {
        const angle = Math.atan2(e.clientY - centreY, e.clientX - centreX);
        total += Math.atan2(Math.sin(angle - previous), Math.cos(angle - previous));
        previous = angle;
        turn ??= radius > 9 && Math.abs(total) * radius > (current === 'Detail' || kind === 'encoder' ? .56 : .81) * Math.hypot(dx, dy);
      }
      if (loose) handling?.move(dx,dy);
      else if (kind === 'plate') machine.liftPlate(dy*(camera.top-camera.bottom)/(camera.zoom*height*mm));
      else if (dragPlane) dragPlane(dx,dy);
      else if (dragGauge) dragGauge(dx, dy);
      else if (swivel) machine.moveSlide(swivel, angleAtStart + delta * (e.shiftKey ? .05 : .3));
      else if (kind === 'travel') machine.move(component.spec.id, initial + slideDelta(dx, dy));
      else if (slideDelta) {
        machine.moveSlide(component, initial + slideDelta(dx, dy));
      } else if (kind === 'axis' || kind === 'encoder') {
        const axis = component.spec;
        const revolutions = turn ? total * facing / tau : delta / 44;
        const travel = revolutions * axis.pitch * (e.shiftKey ? 10 : 1);
        if (kind === 'encoder') machine.command(axis.id, initial + travel);
        else machine.move(axis.id, initial + travel * axis.clockwise);
      } else if (kind === 'speed') {
        const { range, dial } = component.spec;
        const fraction = turn ? total * facing / dial.sweep : delta / 215;
        component.setSpeed(initial + fraction * (range[1] - range[0]));
      } else if (kind === 'panel') {
        const [x, y] = component.spec.drag;
        component.set(initial + (x * dx + y * dy) / clamp(width * .24, 105, 240));
      } else if (kind === 'grip') machine.setFixture(initial + delta / 120);
      actions.redraw();
    };
    function finish(released) {
      cancelGesture = null;
      if (loose) handling?.drop(released);
      if (kind === 'plate') machine.releasePlate();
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
      if ((dragPlane || loose) && e.type === 'pointerup' && (moved || Math.hypot(e.clientX-startX,e.clientY-startY)>=3)) move(e);
      finish(e.type === 'pointerup');
      if (!heldToStop && shouldActivate(event, e, moved)) activate(action);
      if (e.type === 'pointerup' && e.pointerType !== 'touch' && (moved || (!rotary && kind !== 'controller'))) queueHover(e);
    };
    cancelGesture = () => {
      finish(false);
      // OrbitControls owns capture for touches and drags over the controller.
      if (!touch && kind !== 'controller' && el.hasPointerCapture(event.pointerId)) {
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
    if (hit?.kind === 'cncScreen' && hit.component.page !== null) {
      e.stopPropagation(); e.preventDefault();
      hit.component.turn(Math.sign(e.deltaY));
      actions.redraw();
      return;
    }
    if (current==='Display' && hit?.kind==='lcd') {
      e.stopPropagation(); e.preventDefault();
      machine.panel.press(e.deltaY<0 ? 'Up' : 'Down');
      actions.redraw();
      return;
    }
    if (!hit || !['axis','speed','encoder'].includes(hit.kind)) return;
    e.stopPropagation(); e.preventDefault();
    const control = hit.component, dir = -Math.sign(e.deltaY || e.deltaX);
    if (hit.kind === 'speed') control.setSpeed(control.target + dir * (e.shiftKey ? 100 : 10));
    else if (hit.kind === 'encoder') machine.jog(control.spec.id, dir, true);
    else machine.move(control.spec.id, control.position + dir * (e.shiftKey ? control.spec.pitch : control.increment));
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
        rig.monitor(renderer,scene,width,height,resizePending);
        resizePending = false;
        return;
      }
      // Resizing clears WebGL. Do it in the same frame as the next draw,
      // so a sliding sidebar never leaves a blank canvas between frames.
      if (resizePending) {
        renderer.setSize(width, height, false);
        resizePending = false;
      }
      if (navigation.following && (lidHeight !== lidLift() || gap !== printGap() ||
        (current === 'Work view' && workWidth !== (machine.sheets.length>1 ? 500 : machine.blank.length)))) project();
      rig.update();
      // Follow the moving part until the user takes over the camera.
      if (trackedTable && navigation.following) {
        trackedTable.getWorldPosition(delta).sub(tablePosition);
        tablePosition.add(delta);
        // Keep the nozzle under the pointer when dragging in close-up.
        const draggingHead = !machine.printing && (held?.component === machine.axes.X || held?.kind === 'cover');
        if (!draggingHead || !['Nozzle','Toolhead'].includes(current)) {
          camera.position.add(delta);
          controls.target.add(delta);
        }
      }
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
    },
  };
}
