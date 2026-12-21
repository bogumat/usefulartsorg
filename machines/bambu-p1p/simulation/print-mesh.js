import { Box3, BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Ray, Vector3 } from '../../../engine/rendering/three.js';
import { stride, WIDTH, HEIGHT } from '../../../engine/processes/printing/print-path.js';
import { plateAngle, plateRise } from './mechanics.js';

// One draw call per object, independent of the number of layers or AMS
// changes. Only the active bead and newly revealed instances are uploaded.
function strands(part) {
  const { piece, moves, colours, palette } = part;
  const { ends, minX, minY, maxX, maxY, top } = piece;
  const geometry = new BoxGeometry();
  const material = new MeshStandardMaterial({ roughness:.43 });
  const mesh = new InstancedMesh(geometry,material,ends.length);
  mesh.name = 'Printed ' + piece.key;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.count = 0;
  mesh.visible = false;
  mesh.boundingBox = new Box3(new Vector3((minX-maxX)/2,piece.bottom,(minY-maxY)/2),
    new Vector3((maxX-minX)/2,top,(maxY-minY)/2));
  mesh.computeBoundingSphere();
  mesh.boundingBox.getBoundingSphere(mesh.boundingSphere);
  const pigments = [];
  const blend = material.color.clone();
  const matrix = mesh.instanceMatrix.array;
  let completed = 0;

  function write(n,t) {
    const end = ends[n], i = end*stride, j = i-stride;
    const dx = moves[i]-moves[j], dy = moves[i+1]-moves[j+1], dh = moves[i+2]-moves[j+2];
    const w = moves[i+WIDTH], h = moves[i+HEIGHT];
    const length = Math.hypot(dx,dy) || 1;
    const x = dx/length, y = dy/length;
    // Extend the ends slightly to close the outside of bends.
    const span = length*t + Math.min(w*.38,length*t*.24);
    const k = 16*n;
    matrix[k] = x*span;
    matrix[k+1] = dh*t;
    matrix[k+2] = -y*span;
    matrix[k+5] = h;
    matrix[k+8] = y*w;
    matrix[k+10] = x*w;
    matrix[k+12] = moves[j]-128-part.x+dx*t/2;
    matrix[k+13] = moves[j+2]-h/2+dh*t/2;
    matrix[k+14] = 128-moves[j+1]-part.z-dy*t/2;
    const index = colours[end];
    const filament = palette[index];
    const inks = pigments[index] ??= filament.colours.map(c => material.color.clone().set(c));
    if (filament.material === 'silk') {
      // The four silk pigments are side by side. Use the wall normal
      // from the path tangent so a loose vase keeps its colours as it turns.
      const u = x+y, v = y-x;
      blend.copy(inks[u < 0 ? 2 : 0]).lerp(inks[v < 0 ? 3 : 1], v*v/2);
      mesh.setColorAt(n,blend);
    } else mesh.setColorAt(n,inks[0]);
  }
  function reveal(index,t) {
    const from = completed;
    while (completed < ends.length && ends[completed] <= index) write(completed++,1);
    mesh.count = completed;
    if (t && ends[completed] === index+1) write(mesh.count++,t);
    mesh.visible = mesh.count > 0;
    if (mesh.count === from) return;
    for (const attr of [mesh.instanceMatrix,mesh.instanceColor]) {
      attr.addUpdateRange(from*attr.itemSize,(mesh.count-from)*attr.itemSize);
      attr.needsUpdate = true;
    }
  }
  return { mesh, reveal };
}

// Beads near each other in G-code usually form a short section of wall.
// Index the final matrices once in part space so the same bounds work
// during a fall or drag. A hit still uses the actual cube faces and UVs.
function enablePicking(mesh) {
  const batch = 64;
  if (mesh.count <= batch) {
    delete mesh.raycast;
    return;
  }
  const groups = [], bounds = new Box3(), beadBounds = new Box3();
  const centre = new Vector3(), size = new Vector3(), m = mesh.instanceMatrix.array;
  for (let first = 0; first < mesh.count; first += batch) {
    const box = new Box3(), end = Math.min(first+batch,mesh.count);
    for (let k = 16*first; k < 16*end; k += 16) {
      // Absolute row sums give the axis-aligned size of a transformed
      // unit cube, including slope and the extra overlap at each bend.
      centre.fromArray(m,k+12);
      size.set(Math.abs(m[k])+Math.abs(m[k+4])+Math.abs(m[k+8]),
        Math.abs(m[k+1])+Math.abs(m[k+5])+Math.abs(m[k+9]),
        Math.abs(m[k+2])+Math.abs(m[k+6])+Math.abs(m[k+10]));
      box.union(beadBounds.setFromCenterAndSize(centre,size));
    }
    box.expandByScalar(1e-6);
    bounds.union(box);
    groups.push({ first, end, box });
  }
  const ray = new Ray(), matrix = new Matrix4(), bead = new Mesh(mesh.geometry,mesh.material);
  mesh.raycast = (caster,hits) => {
    ray.copy(caster.ray).applyMatrix4(matrix.copy(mesh.matrixWorld).invert());
    if (!ray.intersectsBox(bounds)) return;
    for (const { first, end, box } of groups) {
      if (!ray.intersectsBox(box)) continue;
      for (let i = first; i < end; i++) {
        mesh.getMatrixAt(i,matrix);
        bead.matrixWorld.multiplyMatrices(mesh.matrixWorld,matrix);
        const start = hits.length;
        bead.raycast(caster,hits);
        for (let j = start; j < hits.length; j++) {
          hits[j].object = mesh;
          hits[j].instanceId = i;
        }
      }
    }
  };
}

export function bindSlicedPrint(root, printer) {
  // Hand the same buffers over to the loose part when the plate flexes.
  const live = new Map(), released = new Map();
  function update() {
    const run = printer.run;
    for (const [part,entry] of live) {
      if (run?.parts.includes(part)) continue;
      entry.mesh.removeFromParent();
      live.delete(part);
      if (printer.parts.items.some(p => p.stock.path === part)) released.set(part,entry);
      else {
        entry.mesh.dispose();
        entry.mesh.geometry.dispose();
        entry.mesh.material.dispose();
      }
    }
    if (!run || !printer.started) return;
    for (const part of run.parts) {
      if (!live.has(part)) {
        const entry = strands(part);
        root.add(entry.mesh);
        // The plate is the handle until the object is free. Avoid testing
        // hundreds of thousands of individual strands on every pointer move.
        entry.mesh.raycast = () => {};
        live.set(part,entry);
      }
      const { mesh,reveal } = live.get(part);
      mesh.position.set(part.x,plateRise(printer.plateLift,part.z),part.z);
      mesh.rotation.x = plateAngle(printer.plateLift,part.z);
      reveal(run.index,printer.fraction);
    }
  }
  function finish({ path }) {
    const entry = released.get(path) ?? strands(path);
    released.delete(path);
    entry.reveal(Infinity,0);
    enablePicking(entry.mesh);
    return entry.mesh;
  }
  return { update,finish };
}
