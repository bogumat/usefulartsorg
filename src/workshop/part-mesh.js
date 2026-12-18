import { discard, mount } from './tooling.js';

// Independent of the bed, spindle and fixtures. The same mesh is used for
// picking, dragging and inspection after a piece has left its machine.
export function bindParts(base, parts, targets, createMesh) {
  const root = mount(base, 'Loose parts'), pieces = new Map();
  function updateParts() {
    for (const [part, mesh] of pieces) {
      if (parts.items.includes(part)) continue;
      targets.delete(mesh);
      pieces.delete(part);
      for (const material of [mesh.material].flat()) material.dispose();
      if (mesh.isInstancedMesh) mesh.dispose();
      discard(mesh);
    }
    for (const part of parts.items) {
      let mesh = pieces.get(part);
      if (!mesh) {
        mesh = createMesh(part.stock);
        mesh.userData.loose = true;
        mesh.name = 'Part ' + part.id;
        root.add(mesh);
        pieces.set(part, mesh);
        targets.set(mesh, { object: mesh, kind: 'part', component: part });
      }
      mesh.position.fromArray(part.position);
      mesh.quaternion.copy(part.rotation);
    }
  }
  return { updateParts, partMesh: part => pieces.get(part) };
}
