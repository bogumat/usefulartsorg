import { BufferGeometry, DoubleSide, Float32BufferAttribute, InstancedMesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D } from './three.js';
import { materials } from '../materials/materials.js';
import { tau } from '../mechanics/mechanics.js';
import { mount } from './tooling.js';

// A tapered strip wound around local Z. The cut edges have thickness, so
// tumbling chips still catch light when viewed edge-on.
function shaving(turns, width) {
  const positions = [], indices = [];
  const segments = Math.max(6, Math.ceil(turns*15));
  for (let i=0; i<=segments; i++) {
    const t = i/segments, angle = (t-.5)*turns*tau;
    const strip = width*(.66 + .34*Math.sin(Math.PI*t));
    const z = (t-.5)*width*1.28*turns;
    for (const [r, side] of [[1,-1],[1,1],[.86,1],[.86,-1]]) {
      positions.push(r*Math.sin(angle), -r*Math.cos(angle), z + side*strip*.5);
    }
    if (!i) continue;
    for (let k=0; k<4; k++) {
      const a = 4*(i-1)+k, b = 4*(i-1)+(k+1)%4;
      indices.push(a,b,a+4, b,b+4,a+4);
    }
  }
  const n = 4*segments;
  indices.push(0,1,2, 2,3,0, n+2,n+1,n, n,n+3,n+2);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Soft contact darkening only where metal has actually come to rest.
function footprint() {
  const positions = [0,0,0], colours = [0,0,0,.34], faces = [];
  for (let i=0; i<12; i++) {
    const a = i*tau/12;
    positions.push(1.4*Math.sin(a),0,1.4*Math.cos(a));
    colours.push(0,0,0,0);
    faces.push(0,i+1,(i+1)%12+1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions,3));
  geometry.setAttribute('color', new Float32BufferAttribute(colours,4));
  geometry.setIndex(faces);
  return geometry;
}

// Three curl shapes and one shadow batch. Neither picking nor camera fitting
// should be affected by a chip passing in front of a handwheel.
export function bindChips(base, machine) {
  const { chips } = machine;
  const root = mount(base, 'Swarf'), pose = new Object3D();
  const material = new MeshStandardMaterial({ side: DoubleSide, envMapIntensity: .45, flatShading: true });
  const shadow = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  const tint = material.color.clone();
  let revision = -1, alloy, contacts;
  function instances(geometry, mat) {
    const batch = new InstancedMesh(geometry, mat, chips.profile.capacity);
    batch.frustumCulled = false;
    batch.raycast = () => {};
    root.add(batch);
    return batch;
  }
  function createMeshes(name) {
    for (const batch of [...root.children]) {
      batch.geometry.dispose();
      batch.dispose();
      root.remove(batch);
    }
    alloy = name;
    const stock = materials[name];
    material.setValues({ ...stock, roughness: stock.roughness*.83 });
    const { turns, width } = chips.profile;
    for (let i=0; i<turns.length; i++) {
      instances(shaving(chips.turns(name, i), width), material);
    }
    contacts = instances(footprint(), shadow);
  }
  return () => {
    if (revision === chips.revision) return;
    revision = chips.revision;
    root.visible = !!chips.count;
    if (!root.visible) return;
    if (alloy !== machine.blank.material) createMeshes(machine.blank.material);
    for (const batch of root.children) batch.count = 0;
    for (const p of chips.particles) {
      const batch = root.children[p.variant];
      pose.position.set(p.x,p.y,p.z);
      pose.rotation.set(p.tilt,p.yaw,p.roll,'YXZ');
      pose.scale.setScalar(p.size);
      pose.updateMatrix();
      batch.setMatrixAt(batch.count, pose.matrix);
      batch.setColorAt(batch.count++, tint.setScalar(p.tint));
      if (p.support != null) {
        pose.position.y = p.y - p.clearance + .035;
        pose.rotation.set(0,p.yaw,0);
        pose.scale.z *= Math.max(1, chips.turns(alloy,p.variant)*.72);
        pose.updateMatrix();
        contacts.setMatrixAt(contacts.count++, pose.matrix);
      }
    }
    for (const batch of root.children) {
      batch.visible = batch.count > 0;
      if (!batch.visible) continue;
      for (const attr of [batch.instanceMatrix, batch.instanceColor]) {
        if (!attr) continue;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, batch.count*attr.itemSize);
        attr.needsUpdate = true;
      }
    }
  };
}
