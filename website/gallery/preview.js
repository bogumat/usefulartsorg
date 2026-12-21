import { Box3, BufferAttribute, BufferGeometry, Matrix3, Matrix4, Mesh, Vector3 } from '../../engine/rendering/three.js';

export function preparePreview(model) {
  model.getObjectByName('RearHolder')?.removeFromParent(); // gallery shows the AMS configuration
  model.updateMatrixWorld(true);
}

// Measure the exact swept diameter at build time, with a fallback for a new catalogue entry.
export function previewFit(model) {
  const bounds = new Box3().setFromObject(model, true);
  const size = bounds.getSize(new Vector3());
  const centre = bounds.getCenter(new Vector3());
  const point = new Vector3();
  let radiusSq = 0;
  model.traverse(child => {
    if (!child.isMesh) return;
    const vertices = child.geometry.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i).applyMatrix4(child.matrixWorld).sub(centre);
      radiusSq = Math.max(radiusSq, point.x ** 2 + point.z ** 2);
    }
  });
  return { size, centre, diameter: 2 * Math.sqrt(radiusSq) };
}

// A preview turns as one rigid assembly. Only combine opaque leaves with
// identical materials and attributes. Glass, moving rigs and their assets
// in the workshop are never modified.
export function batchPreview(model) {
  const groups = new Map();
  const inverse = new Matrix4().copy(model.matrixWorld).invert();
  model.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh || mesh.children.length ||
        mesh.morphTargetInfluences || mesh.renderOrder || !mesh.layers.isEnabled(0)) return;
    const { geometry, material } = mesh;
    // Retain the large castings in their packed GPU format. The small
    // fittings account for most draw calls with much less data to copy.
    if (geometry.attributes.position.count > 8192 ||
        Array.isArray(material) || material.transparent || material.transmission ||
        !geometry.index || geometry.groups.length || geometry.attributes.tangent ||
        geometry.drawRange.start || geometry.drawRange.count !== Infinity) return;
    const matrix = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    if (matrix.determinant() <= 0) return; // preserve mirrored winding
    const layout = Object.entries(geometry.attributes).map(([key, a]) =>
      [key, a.itemSize, a.array.constructor.name, a.normalized].join(':')).sort();
    const key = [material.id, ...layout].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ mesh, geometry, matrix });
  });
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const batch = new Mesh(mergePreview(group), group[0].mesh.material);
    for (const { mesh } of group) mesh.removeFromParent();
    model.add(batch);
  }
}

// Never bake a transform back into a quantised GLB position or normal.
// Write directly to the final buffers, retaining the original UVs and colours.
function mergePreview(group) {
  let vertices = 0, indices = 0;
  for (const { geometry } of group) {
    vertices += geometry.attributes.position.count;
    indices += geometry.index.count;
  }
  const merged = new BufferGeometry();
  const Index = vertices > 65535 ? Uint32Array : Uint16Array;
  const index = new Index(indices);
  merged.setIndex(new BufferAttribute(index, 1));
  for (const [key, a] of Object.entries(group[0].geometry.attributes)) {
    const transform = key === 'position' || key === 'normal';
    const Type = transform ? Float32Array : a.array.constructor;
    merged.setAttribute(key, new BufferAttribute(new Type(vertices * a.itemSize), a.itemSize, !transform && a.normalized));
  }
  const v = new Vector3(), normalMatrix = new Matrix3();
  let vertex = 0, offset = 0;
  for (const { geometry, matrix } of group) {
    const source = geometry.index.array;
    for (let i = 0; i < source.length; i++) index[offset++] = vertex + source[i];
    normalMatrix.getNormalMatrix(matrix);
    for (const [key, a] of Object.entries(geometry.attributes)) {
      const dest = merged.attributes[key].array;
      let start = vertex * a.itemSize;
      if (key === 'position' || key === 'normal') {
        for (let i = 0; i < a.count; i++) {
          v.fromBufferAttribute(a, i);
          if (key === 'position') v.applyMatrix4(matrix);
          else v.applyNormalMatrix(normalMatrix);
          v.toArray(dest, start);
          start += 3;
        }
      } else if (a.isInterleavedBufferAttribute) {
        for (let i = 0; i < a.count; i++) {
          const src = i * a.data.stride + a.offset;
          for (let c = 0; c < a.itemSize; c++) dest[start++] = a.array[src + c];
        }
      } else dest.set(a.array, start);
    }
    vertex += geometry.attributes.position.count;
    if (geometry.boundingSphere) {
      const sphere = geometry.boundingSphere.clone().applyMatrix4(matrix);
      if (merged.boundingSphere) merged.boundingSphere.union(sphere);
      else merged.boundingSphere = sphere;
    }
  }
  if (group.some(({ geometry }) => !geometry.boundingSphere)) merged.boundingSphere = null;
  return merged;
}
