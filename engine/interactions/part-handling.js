import { CanvasTexture, Group, InstancedMesh, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3 } from '../rendering/three.js';
import { clamp, mm } from '../mechanics/mechanics.js';
import { printerBench, purge } from '../processes/printing/purge.js';

// The machine frame is in metres, the loose pieces and supports in mm.
function mat(width,depth,centreX,centreZ) {
  const canvas = document.createElement('canvas');
  canvas.width = width*2;
  canvas.height = depth*2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2,2);
  ctx.fillStyle = '#101918';
  ctx.beginPath();
  ctx.roundRect(0,0,width,depth,9);
  ctx.fill();
  ctx.strokeStyle = '#46524a';
  ctx.lineWidth = .6;
  ctx.stroke();
  for (let x=10; x<width; x+=10) {
    ctx.fillStyle = x%50 ? '#1a2522' : '#24342e';
    ctx.fillRect(x,10,.45,depth-20);
    ctx.fillStyle = '#8d937f';
    ctx.fillRect(x,depth-9,.6,x%50 ? 2.5 : 6);
  }
  for (let z=10; z<depth; z+=10) {
    ctx.fillStyle = z%50 ? '#1a2522' : '#24342e';
    ctx.fillRect(10,z,width-20,.45);
    ctx.fillStyle = '#8d937f';
    ctx.fillRect(3,z,z%50 ? 2.5 : 6,.6);
  }
  for (const x of [10,width-10]) for (const z of [10,depth-10]) {
    ctx.fillStyle = '#d99950';
    ctx.fillRect(x-4,z-.5,8,1);
    ctx.fillRect(x-.5,z-4,1,8);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const mesh = new Mesh(new PlaneGeometry(width, depth), new MeshBasicMaterial({
    map, transparent: true, depthWrite: false, toneMapped: false,
  }));
  mesh.rotation.x = -Math.PI/2;
  mesh.position.set(centreX,-.25,centreZ);
  mesh.renderOrder = -2;
  return mesh;
}

function shadowMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const fade = ctx.createRadialGradient(64,64,12,64,64,64);
  fade.addColorStop(0,'#000');
  fade.addColorStop(.6,'#000a');
  fade.addColorStop(1,'#0000');
  ctx.fillStyle = fade;
  ctx.fillRect(0,0,128,128);
  return new CanvasTexture(canvas);
}

// Find the top of a nearby support. The carry height tapers down past an
// edge, giving the hand room to clear the edge before lowering a piece.
function heightAt(machine, x, z, margin) {
  let top = 0;
  for (const support of machine.parts.supports) {
    if (support.enabled && !support.enabled(machine)) continue;
    const [u,v,w] = support.at?.(machine) ?? [0,0,0];
    for (const [cx,cy,cz,b,h,d] of support.boxes) {
      const y = v+cy+h/2;
      if ((!support.bed && y > 122) || y <= top) continue;
      const gap = Math.max(Math.abs(x-u-cx)-b/2, Math.abs(z-w-cz)-d/2);
      const lift = margin && support.table && machine.stock ? (machine.blank.height+12) : 0;
      if (gap <= margin) top = Math.max(top,y+lift);
      else if (margin) top = Math.max(top,y+lift-(gap-margin)*2);
    }
  }
  return top;
}

export function createPartHandling(machine, rig, scene, camera, canvas) {
  const { parts } = machine;
  const space = new Group();
  rig.base.getWorldPosition(space.position);
  rig.base.getWorldQuaternion(space.quaternion);
  space.scale.setScalar(mm);
  scene.add(space);
  const [width,depth,centreX,centreZ] = machine.spec.laser ? [920,960,0,130] : machine.spec.ams ? printerBench :
    machine.spec.cnc ? [820,700,55,120] : [680,460,0,40];
  const pad = mat(width,depth,centreX,centreZ), shade = shadowMap(), shadows = new Map();
  space.add(pad);
  // Keep a whole AMS job's worth of small contact shadows in one draw.
  const shadowPose = space.matrix.clone();
  let curlShadows;
  function shadePile(curls) {
    if (!curlShadows || curlShadows.instanceMatrix.count < curls.length) {
      const plane = curlShadows?.geometry ?? new PlaneGeometry(16,16).rotateX(-Math.PI/2);
      const material = curlShadows?.material ?? new MeshBasicMaterial({
        map:shade, transparent:true, depthWrite:false, toneMapped:false, opacity:.86,
      });
      curlShadows?.removeFromParent();
      curlShadows?.dispose();
      curlShadows = new InstancedMesh(plane,material,Math.max(32,curls.length*2));
      curlShadows.frustumCulled = false;
      space.add(curlShadows);
    }
    curlShadows.count = 0;
    for (const p of curls) if ((p.y < 12 || p === machine.heldCurl) && rig.partMesh(p)?.visible) {
      curlShadows.setMatrixAt(curlShadows.count++,shadowPose.makeTranslation(p.x,0,p.z));
    }
    curlShadows.instanceMatrix.needsUpdate = true;
  }
  const marker = document.createElement('div');
  marker.className = 'part-grip';
  marker.hidden = true;
  canvas.parentElement.append(marker);
  let drag;
  function grab(action) {
    const { component: part, local, point } = action;
    if (action.kind === 'purge') {
      if (!machine.grabCurl(part)) return;
      drag = { part, local, point:new Vector3(part.x,part.y,part.z), lift:Math.min(part.y+2,purge.maxLift), curl:true };
      canvas.style.cursor = 'grabbing';
      return;
    }
    const inset = machine.stock && machine.axes.Y &&
      Math.abs(part.position[1]-machine.process.stockOrigin(machine)[1]) < 1;
    const { length, width, height, diameter } = part.stock.spec;
    const span = Math.max(length,width ?? diameter);
    const margin = span*.6 + 5;
    const start = heightAt(machine,point.x,point.z,0);
    const pickup = clamp(point.y-start,0,Math.max(height ?? diameter,span));
    const carry = Math.max(pickup,span*.56,(height ?? diameter)*.58) + (machine.spec.ams ? 32 : 16);
    const inSheet = part.stock.laser?.disc && Math.abs(part.position[1]-machine.spec.laser.bed)<1;
    const lift = inSheet ? height+5 : inset ? machine.blank.height+8 : machine.spec.ams && machine.onPlate(part) ? 36 : 0;
    const hold = { part, local, point, margin, start, lift:0 };
    hold.floor = (x,z) => clamp(heightAt(machine,x,z,margin)+carry+hold.lift,1,920);
    if (!parts.grab(part,local.toArray(),point.toArray(),lift,hold.floor)) return;
    drag = hold;
    canvas.style.cursor = 'grabbing';
  }
  function holding() {
    return drag && (drag.curl ? machine.heldCurl : parts.grip?.part) === drag.part;
  }
  function move(dx, dy) {
    if (!holding()) return;
    const { point, margin, start, floor } = drag;
    drag.dx = dx;
    drag.dy = dy;
    // Resolve screen displacement in the horizontal plane through the
    // picked point. Keep depth controllable even at grazing camera angles.
    const scale = (camera.top-camera.bottom)/(camera.zoom*canvas.clientHeight*mm);
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld,0);
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld,1);
    const forward = new Vector3().setFromMatrixColumn(camera.matrixWorld,2);
    const delta = right.multiplyScalar(dx*scale).addScaledVector(up,dy*scale);
    const slope = Math.abs(forward.y) < .22 ? .22*Math.sign(forward.y || 1) : forward.y;
    delta.addScaledVector(forward, -delta.y/slope);
    // Project the intended landing spot onto the reachable surface under
    // the cursor. Ease down as the piece moves past the table edge.
    const x0 = point.x+delta.x, z0 = point.z+delta.z;
    if (drag.curl) {
      machine.moveCurl(x0,drag.lift,z0);
      return;
    }
    let lo = 0, hi = Math.max(0,start);
    for (let i=0; i<8; i++) {
      const h = (lo+hi)/2;
      const t = (h-start)/slope;
      if (heightAt(machine,x0+forward.x*t,z0+forward.z*t,margin) > h) lo = h;
      else hi = h;
    }
    const shift = (hi-start)/slope;
    const x = clamp(x0+forward.x*shift, centreX-width/2+margin, centreX+width/2-margin);
    const z = clamp(z0+forward.z*shift, centreZ-depth/2+margin, centreZ+depth/2-margin);
    parts.moveGrip([x,floor(x,z),z]);
  }
  function lift(delta) {
    if (!drag) return;
    drag.lift = drag.curl ? clamp(drag.lift+delta*.3,purge.radius,purge.maxLift) : clamp(drag.lift+delta,-420,880);
    move(drag.dx,drag.dy);
  }
  function drop(finish = false) {
    if (!drag && !parts.grip?.finishing) return;
    if (drag?.curl) machine.dropCurl();
    else parts.drop(finish);
    drag = null;
    marker.hidden = true;
    canvas.style.cursor = '';
  }
  function update(cabinet, purges) {
    pad.visible = !!(purges || parts.items.length || machine.sheetOff || machine.sheetMoving) && !cabinet;
    if (pad.visible && machine.waste?.length) shadePile(machine.waste);
    else if (curlShadows) curlShadows.count = 0;
    for (const [part,shadow] of shadows) {
      if (parts.items.includes(part)) continue;
      shadows.delete(part);
      space.remove(shadow);
      shadow.material.dispose();
      shadow.geometry.dispose();
    }
    for (const part of parts.items) {
      const mesh = rig.partMesh(part);
      const centre = (mesh.boundingSphere ?? mesh.geometry.boundingSphere).center.clone().applyQuaternion(mesh.quaternion).add(mesh.position);
      let shadow = shadows.get(part);
      if (!shadow) {
        shadow = new Mesh(new PlaneGeometry(1,1), new MeshBasicMaterial({
          map:shade, transparent:true, depthWrite:false, toneMapped:false,
        }));
        shadow.rotation.x = -Math.PI/2;
        shadows.set(part,shadow);
        space.add(shadow);
      }
      const { length,width,diameter } = part.stock.spec;
      const top = heightAt(machine,centre.x,centre.z,0);
      const distance = Math.max(0,centre.y-top);
      shadow.position.set(centre.x,top+.24,centre.z);
      shadow.scale.set(length*1.6+distance*.3, (width ?? diameter)*1.6+distance*.3,1);
      shadow.material.opacity = .84/(1+distance*.016);
    }
    if (!drag) return;
    if (!holding()) { drop(); return; }
    const point = rig.partMesh(drag.part).localToWorld(drag.local.clone()).project(camera);
    marker.hidden = false;
    marker.style.left = (1+point.x)*50+'%';
    marker.style.top = (1-point.y)*50+'%';
  }
  return { grab, move, lift, drop, update, get dragging() { return !!drag; } };
}
