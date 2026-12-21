// A shadow depends on the view from the light. An outline depends on the
// eye and the control colours. Both use the same mesh poses and topology.
// Compare actual values after rig updates, including meshes added or hidden
// by the operator, rather than having every machine maintain a dirty flag.
const version = attribute => attribute?.data?.version ?? attribute?.version;

export function depthChanges() {
  const rows = [];
  let length = 0, changed, projection, eye;
  function visit(object, key) {
    const row = rows[length] ??= { matrix: object.matrixWorld.clone() };
    length++;
    const geometry = object.geometry;
    const position = geometry?.attributes.position, index = geometry?.index;
    const instances = object.instanceMatrix, colour = object.instanceColor;
    if (row.object === object && row.key === key && row.matrix.equals(object.matrixWorld) &&
        row.geometry === geometry && row.position === position && row.positions === version(position) &&
        row.index === index && row.indices === version(index) &&
        row.start === geometry?.drawRange.start && row.count === geometry?.drawRange.count &&
        row.instances === instances && row.transforms === instances?.version && row.size === object.count &&
        row.colours === colour?.version && row.visible === key?.visible && row.side === key?.side) return;
    changed = true;
    row.matrix.copy(object.matrixWorld);
    Object.assign(row, { object, key, geometry, position, positions: version(position),
      index, indices: version(index), start: geometry?.drawRange.start, count: geometry?.drawRange.count,
      instances, transforms: instances?.version, size: object.count, colours: colour?.version,
      visible: key?.visible, side: key?.side });
  }
  return function check(root, camera, maskColour) {
    changed = !length;
    length = 0;
    if (maskColour && (!eye?.equals(camera.matrixWorld) || !projection.equals(camera.projectionMatrix))) {
      (eye ??= camera.matrixWorld.clone()).copy(camera.matrixWorld);
      (projection ??= camera.projectionMatrix.clone()).copy(camera.projectionMatrix);
      changed = true;
    }
    root.traverseVisible(object => {
      if (!object.layers.test(camera.layers)) return;
      if (maskColour) {
        if (object.isMesh) visit(object, maskColour(object));
      } else if (object.castShadow) {
        if (object.isMesh) visit(object, object.material);
        // The D1 switches the alignment projector on and off independently
        // of head motion. Its target as well as the lamp can move.
        if (object.isLight) {
          visit(object, object.shadow.autoUpdate);
          if (object.target) visit(object.target);
        }
      }
    });
    changed ||= length !== rows.length;
    rows.length = length;
    return changed;
  };
}

export function cacheShadows(renderer, scene) {
  const changed = depthChanges();
  renderer.shadowMap.autoUpdate = false;
  // Three calls this after updating world matrices, before its shadow pass.
  // The highlight pass renders only the model and never requests shadows.
  scene.onBeforeRender = (_, root, camera) => {
    renderer.shadowMap.needsUpdate = changed(root, camera);
  };
}
