import { Box3, Vector3 } from '../rendering/three.js';

// Build contacts from the actual visible CAD meshes in the machine frame.
// One kinematic body per mesh lets a wheel, the table or a door move without
// re-triangulating its geometry. Scale is baked in (Rapier uses cm).
function triangles(R, geometry, scale) {
  const { position } = geometry.attributes, { start, count } = geometry.drawRange;
  const end = Math.min(start+count, geometry.index?.count ?? position.count);
  if (end-start < 3) return;
  const vertices = new Float32Array(position.count*3);
  for (let i=0; i<position.count; i++) {
    vertices[3*i] = position.getX(i)*scale.x;
    vertices[3*i+1] = position.getY(i)*scale.y;
    vertices[3*i+2] = position.getZ(i)*scale.z;
  }
  const indices = new Uint32Array(end-start);
  if (geometry.index) indices.set(geometry.index.array.subarray(start,end));
  else for (let i=0; i<indices.length; i++) indices[i] = start+i;
  return R.ColliderDesc.trimesh(vertices,indices);
}

// A tile owns complete faces, including any rim or bore faces. Compact its
// indices so Rapier only copies the vertices used by this region of stock.
function tileShape(R, tile, position, scale) {
  const vertices = [], indices = [], remap = new Map();
  function vertex(i) {
    let local = remap.get(i);
    if (local === undefined) {
      local = remap.size;
      remap.set(i,local);
      vertices.push(position.getX(i)*scale.x,position.getY(i)*scale.y,position.getZ(i)*scale.z);
    }
    return local;
  }
  tile.forEachTriangle((a,b,c) => { indices.push(vertex(a),vertex(b),vertex(c)); });
  if (indices.length) return R.ColliderDesc.trimesh(new Float32Array(vertices),new Uint32Array(indices));
}

export function sceneContacts(model, base, parts, prepare) {
  const { world, R } = parts;
  const bodies = new Map(), moves = [], bounded = new WeakMap();
  const frame = base.matrixWorld.clone(), matrix = frame.clone(), bounds = new Box3();
  const rotation = base.quaternion.clone(), shift = new Vector3(), scale = new Vector3();
  const q = rotation.clone(), p = shift.clone();
  let revision = 0;

  function attach(shape, body) {
    return world.createCollider(shape.setFriction(.45).setRestitution(.02),body);
  }

  // Keep all tiles on one body. Even a cut during a rapid traverse must
  // interpolate from the previous table pose, including newly exposed faces.
  function syncStock(entry, reach) {
    const { geometry, tiles, body } = entry;
    let travel = entry.position.distanceTo(shift);
    if (!entry.rotation.equals(rotation)) {
      // Bound the chord travelled by the furthest corner during the slerp.
      const { min, max } = geometry.boundingBox;
      const radius = Math.hypot(Math.max(-min.x,max.x)*scale.x,
        Math.max(-min.y,max.y)*scale.y,Math.max(-min.z,max.z)*scale.z);
      travel += 2*radius*Math.sin(entry.rotation.angleTo(rotation)/2);
    }
    const inReach = box => {
      bounds.copy(box).applyMatrix4(matrix);
      return reach.some(r => bounds.distanceToPoint(r.point) <= r.distance + travel*.01);
    };
    const nearby = inReach(geometry.boundingBox);
    for (const state of tiles) {
      const { tile } = state;
      if (state.version === tile.version) continue;
      if (state.collider) {
        world.removeCollider(state.collider,true);
        state.collider = null;
      }
      if (!nearby || !inReach(tile.bounds)) continue;
      const shape = tileShape(R,tile,geometry.attributes.position,scale);
      // This body follows a prescribed machine pose. Computing inertia from
      // the currently loaded subset of tiles is both costly and misleading.
      if (shape) state.collider = attach(shape.setDensity(0),body);
      state.version = tile.version;
    }
  }

  function sync(dt) {
    prepare();
    frame.copy(base.matrixWorld).invert();
    revision++;
    moves.length = 0;
    // Build lazily near a piece, allowing for the full travel of this frame.
    // Retain unchanged solids, but cull a changing stock surface before
    // rebuilding its many triangles when previous pieces are on the bench.
    const reach = parts.items.map(({ stock,position,velocity }) => {
      const { length, height, width, diameter } = stock.spec;
      const radius = Math.hypot(width ? length/2 : length,height ?? diameter/2,(width ?? diameter)/2);
      const speed = Math.max(parts.grip ? 1800 : 0,Math.hypot(...velocity));
      return { point:new Vector3(...position).multiplyScalar(.001), distance:(radius+speed*dt+12)*.001 };
    });
    model.traverseVisible(mesh => {
      // Layer 1 contains enlarged picking handles. Instanced curls are
      // lightweight swarf, handled separately from the solid machine.
      if (!mesh.isMesh || !mesh.layers.isEnabled(0) || mesh.isInstancedMesh || mesh.userData.loose || mesh.userData.noContact) return;
      const g = mesh.geometry;
      if (!g.drawRange.count) return;
      let entry = bodies.get(mesh);
      matrix.multiplyMatrices(frame,mesh.matrixWorld);
      const version = g.attributes.position.version;
      const rebuild = !entry || entry.geometry !== g ||
        (!g.stockTiles && (entry.version !== version || entry.count !== g.drawRange.count));
      if (!g.stockTiles && rebuild) {
        // Wires and other deforming meshes change bounds with their vertices.
        if (bounded.get(g) !== version) {
          if (!g.boundingBox || version) g.computeBoundingBox();
          bounded.set(g,version);
        }
        bounds.copy(g.boundingBox).applyMatrix4(matrix);
        if (!reach.some(r => bounds.distanceToPoint(r.point) <= r.distance)) return;
      }
      matrix.decompose(shift,rotation,scale);
      shift.multiplyScalar(100);
      scale.multiplyScalar(100);
      if (entry && (rebuild || entry.scale.distanceToSquared(scale) > 1e-14)) {
        world.removeRigidBody(entry.body);
        bodies.delete(mesh);
        entry = null;
      }
      if (!entry) {
        const shape = g.stockTiles ? null : triangles(R,g,scale);
        if (!g.stockTiles && !shape) return;
        const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(shift.x,shift.y,shift.z).setRotation(rotation));
        for (let node = mesh; node; node = node.parent) {
          if (node.userData.axis) {
            body.userData = { axis:node.userData.axis };
            break;
          }
        }
        if (shape) attach(shape,body);
        entry = { body, geometry:g, version, count:g.drawRange.count, scale:scale.clone(),
          position:shift.clone(), rotation:rotation.clone() };
        if (g.stockTiles) entry.tiles = g.stockTiles.map(tile => ({ tile }));
        bodies.set(mesh,entry);
      } else if (!entry.position.equals(shift) || !entry.rotation.equals(rotation)) {
        moves.push({ entry, to:shift.clone(), end:rotation.clone() });
      }
      if (entry.tiles) syncStock(entry,reach);
      entry.seen = revision;
    });
    for (const [mesh,entry] of bodies) {
      if (entry.seen === revision) continue;
      world.removeRigidBody(entry.body);
      bodies.delete(mesh);
    }
    return moves.length;
  }
  function step(t) {
    for (const { entry, to, end } of moves) {
      entry.body.setNextKinematicTranslation(p.lerpVectors(entry.position,to,t));
      entry.body.setNextKinematicRotation(q.slerpQuaternions(entry.rotation,end,t));
      if (t === 1) {
        entry.position.copy(to);
        entry.rotation.copy(end);
      }
    }
  }
  return { sync, step };
}
