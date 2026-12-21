import { Box3, BufferGeometry, Mesh, Ray, Vector3 } from '../rendering/three.js';

// Meshoptimizer already places nearby CAD triangles together. Keep that order
// (including equal-distance hits) and bound contiguous ranges in local space.
// Wheels, doors and carriages can move without rebuilding the index.
const span = 32 * 3;
function buildRanges(position, index) {
  const total = index?.count ?? position.count;
  const point = new Vector3(), pages = [];
  for (let start = 0; start < total; start += span) {
    if (start % (16 * span) === 0) pages.push({ box: new Box3(), ranges: [] });
    const page = pages.at(-1), box = new Box3(), end = Math.min(total, start + span);
    for (let i = start; i < end; i++) {
      box.expandByPoint(point.fromBufferAttribute(position, index ? index.getX(i) : i));
    }
    // Be conservative along the edges of flat faces after matrix inversion.
    page.box.union(box.expandByScalar(1e-8));
    page.ranges.push({ box, start, count: end - start, materialIndex: 0 });
  }
  return pages;
}

const version = attribute => attribute?.data?.version ?? attribute?.version;
function indexedRaycast(geometry) {
  const { index, attributes: { position } } = geometry;
  const positions = version(position), indices = version(index);
  const pages = buildRanges(position, index);
  // Use a private geometry view for the candidate groups. Three still handles
  // sidedness, near/far, normals, UVs and face IDs against the original buffers.
  const view = new BufferGeometry(), probe = new Mesh(view, []);
  const local = new Ray();
  view.index = index;
  view.boundingSphere = geometry.boundingSphere;
  return function raycast(raycaster, hits) {
    if (this.geometry !== geometry || geometry.attributes.position !== position ||
        geometry.index !== index || version(position) !== positions || version(index) !== indices ||
        geometry.drawRange.start % 3 || Array.isArray(this.material) || !this.material) {
      return Mesh.prototype.raycast.call(this, raycaster, hits);
    }
    local.copy(raycaster.ray).applyMatrix4(probe.matrixWorld.copy(this.matrixWorld).invert());
    view.groups.length = 0;
    for (const page of pages) {
      if (!local.intersectsBox(page.box)) continue;
      for (const range of page.ranges) if (local.intersectsBox(range.box)) view.groups.push(range);
    }
    if (!view.groups.length) return;
    view.attributes = geometry.attributes;
    view.drawRange = geometry.drawRange;
    probe.material[0] = this.material;
    probe.matrixWorld.copy(this.matrixWorld);
    const first = hits.length;
    probe.raycast(raycaster, hits);
    for (let i = first; i < hits.length; i++) hits[i].object = this;
  };
}

export function acceleratePicking(root) {
  const shared = new Map();
  root.traverse(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.raycast !== Mesh.prototype.raycast ||
        mesh.getVertexPosition !== Mesh.prototype.getVertexPosition || Array.isArray(mesh.material)) return;
    const g = mesh.geometry;
    if (g.stockTiles || g.morphAttributes.position || !g.attributes.position ||
        (g.index?.count ?? g.attributes.position.count) < 1024 * 3) return;
    if (!shared.has(g)) shared.set(g, indexedRaycast(g));
    mesh.raycast = shared.get(g);
  });
}
