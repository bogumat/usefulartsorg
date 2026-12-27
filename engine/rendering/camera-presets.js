import { Box3, Matrix4, Vector3 } from './three.js';
import { mm, tau } from '../mechanics/mechanics.js';

const standardAngles = { Front: [0, 0], Right: [90, 0], Top: [0, 89.95] };
const degrees = angle => tau * angle / 360;

// Tight visible bounds in the selected orientation. A machine can include
// more than one pose here to keep moving assemblies in the overview.
function projectedBounds(camera, machine, rig, scene) {
  const bounds = new Box3(), point = new Vector3();
  const inverse = new Matrix4().makeRotationFromQuaternion(camera.quaternion.clone().invert());
  const pose = new Matrix4();
  function expand(child) {
    if (!child.isMesh || child.isInstancedMesh) return;
    const attr = child.geometry.attributes.position;
    // Compose the camera rotation with each mesh's pose once per mesh.
    pose.multiplyMatrices(inverse, child.matrixWorld);
    for (let i = 0; i < attr.count; i++) {
      point.fromBufferAttribute(attr, i).applyMatrix4(pose);
      bounds.expandByPoint(point);
    }
  }
  const include = object => object.traverseVisible(expand);
  const measure = machine.spec.cameras?.bounds;
  if (measure) measure(machine, rig, scene, include);
  else include(rig.base);
  return {
    centre: bounds.getCenter(new Vector3()).applyQuaternion(camera.quaternion),
    size: bounds.getSize(new Vector3()),
  };
}

// Presets use millimetres throughout, even for nodes built under a scaled
// parent. Only this adapter and the orbit controls work in scene units.
export function cameraPresets({ machine, rig, scene, camera, controls, navigation }) {
  const { spec } = machine;
  const { views = {}, overview, prepare, margin } = spec.cameras ?? {};
  const frame = new Vector3(), previous = new Vector3(), delta = new Vector3();
  const projection = {};
  let preset = {}, tracked, initial, offsetY, aspect;

  function select(request, focusObject, paused) {
    const home = overview?.(machine) ?? 'Machine';
    const selected = request === 'Fit' ? home : request;
    const { name = selected, enclosed = false } = prepare?.(machine, rig, selected, paused) ?? {};
    const definition = Object.hasOwn(views, name) ? views[name] : undefined;
    const view = (typeof definition === 'function' ? definition(machine) : definition) ?? {};
    // A monitor draws through its own lens. Leave the orbit camera intact.
    if (view.monitor && rig.monitor) return { name, monitor: true };
    preset = view;
    tracked = null;
    rig.update();
    const angles = view.angles ?? (Object.hasOwn(standardAngles, name) ? standardAngles[name] : spec.camera);
    const [az, el] = angles.map(degrees);
    const direction = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    if (focusObject) {
      // Inspect a dial from its outward normal with a slight oblique angle.
      const component = rig.targets.get(focusObject).component.spec;
      const outward = new Vector3();
      outward[(component.wheel ?? component.dial).axis] = 1;
      outward.transformDirection(focusObject.matrixWorld);
      direction.multiplyScalar(enclosed ? .65 : .30).add(outward).normalize();
    }
    camera.position.copy(direction);
    camera.lookAt(0, 0, 0);
    const target = controls.target;
    if (focusObject) {
      focusObject.getWorldPosition(target);
      initial = new Vector3(.107, .092);
    } else if (view.frame) {
      initial = new Vector3(...view.frame).multiplyScalar(mm);
      target.set(...(view.target ?? [0, 0, 0])).multiplyScalar(mm);
      if (view.node) {
        const node = rig.node?.(view.node) ?? scene.getObjectByName(view.node);
        if (!node) throw Error(name + ': missing camera node ' + view.node);
        node.getWorldPosition(previous);
        target.applyQuaternion(node.getWorldQuaternion(node.quaternion.clone())).add(previous);
        if (view.follow) tracked = node;
      }
      if (view.offset) target.addScaledVector(new Vector3(...view.offset), mm);
    } else {
      const { centre, size } = projectedBounds(camera, machine, rig, scene);
      target.copy(centre);
      initial = size.multiplyScalar(margin ?? (enclosed ? 1.12 : 1.27));
    }
    camera.position.copy(target).addScaledVector(direction, 2);
    navigation.preset(initial, name === home);
    return { name, enclosed };
  }

  function project(force) {
    projection.width = initial.x / mm;
    projection.height = initial.y / mm;
    projection.offsetY = 0;
    preset.adjust?.(machine, projection);
    const width = projection.width * mm, height = projection.height * mm, shift = projection.offsetY * mm;
    if (!force && frame.x === width && frame.y === height && offsetY === shift) return;
    frame.set(width, height, initial.z);
    offsetY = shift;
    navigation.project(aspect, frame, offsetY);
  }

  return {
    select,
    get keepManual() { return preset.keepManual; },
    resize(ratio) { aspect = ratio; project(true); },
    update(held) {
      if (!navigation.following) return;
      if (preset.adjust) project(false);
      if (!tracked) return;
      tracked.getWorldPosition(delta).sub(previous);
      previous.add(delta);
      if (typeof preset.follow === 'function' && !preset.follow(machine, held)) return;
      camera.position.add(delta);
      controls.target.add(delta);
    },
  };
}
