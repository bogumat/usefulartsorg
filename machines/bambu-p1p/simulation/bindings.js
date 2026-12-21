import { ControlTargets } from '../../../engine/interactions/interactions.js';
import {
  BufferGeometry,
  CatmullRomCurve3,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from '../../../engine/rendering/three.js';
import { around, plateAngle, plateRise, printPoint, segments } from './mechanics.js';
import { bindSlicedPrint } from './print-mesh.js';
import { bindParts } from '../../../engine/rendering/part-mesh.js';
import { cableSocket, ptfeHeight } from './dimensions.js';
import { bindHardware, bindPlate, chamberMonitor } from './hardware.js';
import { filamentLabel, filamentTypes } from '../../../engine/processes/printing/filament.js';
import { mm } from '../../../engine/mechanics/mechanics.js';
import { box, mesh, mount } from '../../../engine/rendering/tooling.js';
import { purge } from '../../../engine/processes/printing/purge.js';
import { bindDisplay } from '../ui/lcd.js';
import { bend } from '../../../engine/rendering/wiring.js';

function plastic({ material, colours }, winding) {
  const { roughness, metalness } = filamentTypes[material];
  const finish = new MeshStandardMaterial({
    color: colours[0], roughness, metalness, vertexColors: !!winding, side: DoubleSide,
  });
  if (material !== 'silk') return finish;

  // Four longitudinal pigments share the nozzle. Approximate their exposure
  // by the direction of the deposited wall in the printer's XY plane. Keep
  // the colour fixed to the work as the camera moves around its flutes.
  const pigments = colours.map(c => finish.color.clone().set(c));
  const width = new Vector2();
  if (winding) {
    winding.computeBoundingBox();
    const { min, max } = winding.boundingBox;
    width.set(min.x, 1 / (max.x - min.x));
  }
  finish.color.set(0xffffff);
  finish.onBeforeCompile = shader => {
    shader.uniforms.pigments = { value: pigments };
    shader.uniforms.winding = { value: width };
    shader.vertexShader = 'uniform vec2 winding; varying vec2 strandDir;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        strandDir = vec2(normal.z + normal.x, normal.x - normal.z);
        if (winding.y > 0.0) {
          float a = (position.x - winding.x) * winding.y * 5.5 - 0.4 + 0.25 * normal.y;
          strandDir = vec2(cos(a), sin(a));
        }`);
    shader.fragmentShader = 'uniform vec3 pigments[4]; varying vec2 strandDir;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec4 weights = max(vec4(strandDir, -strandDir), vec4(0.0));
        weights *= weights;
        weights /= max(dot(weights, vec4(1.0)), 0.00001);
        diffuseColor.rgb *= pigments[0] * weights.x + pigments[1] * weights.y
                          + pigments[2] * weights.z + pigments[3] * weights.w;`);
  };
  return finish;
}

// The GLB shares the ivory winding between the rear holder and slot 1.
// Give each its own finish, keeping the shaded ridges and the flanges intact.
function bindFilament(printer, index, reel, holder) {
  const meshes = [];
  reel.traverse(part => {
    if (part.isMesh && part.material.name.endsWith(' winding')) meshes.push(part);
  });
  // The external feed is the ivory line on the bracket. Exclude the
  // ivory flanges inside RearReel, which use the same GLB material.
  const external = index === printer.spec.ams.slots.length;
  const lead = external ? 'Ivory' : 'PLA' + (index + 1);
  for (const child of holder.children) {
    if (child.name === 'RearReel' || child.name.startsWith('Spool')) continue;
    child.traverse(part => {
      if (part.isMesh && part.material.name === lead) meshes.push(part);
    });
  }
  let last;
  return () => {
    // The rear strand peels upwards to the PTFE inlet. AMS strands feed down.
    reel.rotation.x = printer.reelTravel[index] / (external ? -90 : 90);
    const filament = printer.filaments[index];
    if (last === filament) return;
    for (const part of meshes) {
      const previous = part.material;
      part.material = plastic(filament, previous.vertexColors && part.geometry);
      part.material.name = previous.name;
      if (last) previous.dispose();
    }
    last = filament;
  };
}

function vaseGeometry(end = segments, geometry = new BufferGeometry()) {
  const positions = [],
    indices = [];
  for (let i = 0; i <= Math.ceil(end); i++) {
    const step = Math.min(i,end);
    const top = printPoint(step),
      bottom = printPoint(step - around);
    positions.push(bottom.x, bottom.z, -bottom.y, top.x, top.z, -top.y);
    const a = 2 * i;
    if (i < end) indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
  }
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

// Finished prints share immutable vertex buffers. Each keeps its own
// colour groups, independent of the live print's fractional endpoint.
let finished;
function finishedPrint({ palette, runs, end }) {
  const source = end < segments ? vaseGeometry(end) : (finished ??= vaseGeometry());
  const geometry = new BufferGeometry();
  geometry.setIndex(source.index);
  for (const [name, attr] of Object.entries(source.attributes)) geometry.setAttribute(name,attr);
  geometry.boundingSphere = source.boundingSphere.clone();
  let start = 0;
  for (const [index,count] of runs) {
    geometry.addGroup(start,6*count,index);
    start += 6*count;
  }
  return new Mesh(geometry, palette.map(f => plastic(f)));
}

// Connect successive turns, revealing only the portion already laid down.
function samplePrint(bed, printer) {
  // The G-code renderer shares this mount. Only old tab snapshots need
  // the procedural vase buffers, and only once they have deposited plastic.
  const geometry = new BufferGeometry();
  const materials = [];
  const part = new Mesh(geometry, materials);
  part.name = 'Vase';
  part.visible = false;
  mount(bed, 'Print').add(part);
  // Only the live end of the strip is fractional. Restore it to its
  // precomputed coordinates before revealing the next segment.
  let position;
  function endpoint(i, step) {
    const p = printPoint(step);
    position.setXYZ(2 * i + 1, p.x, p.z, -p.y);
    const q = printPoint(step - around);
    position.setXYZ(2 * i, q.x, q.z, -q.y);
    position.addUpdateRange(6 * i, 6);
    position.needsUpdate = true;
  }
  let count = 0,
    partial,
    previous;
  return () => {
    part.position.y = plateRise(printer.plateLift,0);
    part.rotation.x = plateAngle(printer.plateLift);
    if (printer.run) { part.visible = false; return; }
    if (!position) {
      if (!printer.hasDeposit) return;
      vaseGeometry(segments, geometry);
      // Initial framing may have cached an empty box before any vertices existed.
      geometry.computeBoundingBox();
      position = geometry.attributes.position;
    }
    const { layers } = printer;
    if (previous === layers && partial === layers.length + printer.fraction) return;
    if (partial % 1) {
      endpoint(Math.ceil(partial), Math.ceil(partial));
      const last = geometry.groups.at(-1);
      last.count -= 6;
      if (!last.count) geometry.groups.pop();
    }
    partial = layers.length + printer.fraction;
    part.visible = partial > 0;
    if (previous !== layers || count > layers.length) {
      previous = layers;
      geometry.clearGroups();
      for (const material of materials) material.dispose();
      materials.length = 0;
      count = 0;
    }
    while (materials.length < printer.palette.length) materials.push(plastic(printer.palette[materials.length]));
    while (count < layers.length) {
      const last = geometry.groups.at(-1);
      if (last?.materialIndex === layers[count]) last.count += 6;
      else geometry.addGroup(6 * count, 6, layers[count]);
      count++;
    }
    if (printer.fraction > 0 && count < segments) {
      endpoint(count + 1, partial);
      const last = geometry.groups.at(-1);
      if (last?.materialIndex === printer.partialIndex) last.count += 6;
      else geometry.addGroup(6 * count, 6, printer.partialIndex);
    }
    geometry.setDrawRange(0, 6 * Math.ceil(partial));
  };
}

// A common loop with three retaining clips; the two tails separate at
// the motor cable slot and the diagonal rear PTFE anchor.
function feedLoop(base, printer) {
  const cables = mount(base, 'Moving feed');
  const clipMat = new MeshStandardMaterial({ color: 0x22242b, roughness: 0.48 });
  function line(color, radius) {
    const curve = new CatmullRomCurve3([new Vector3(), new Vector3(0, 1, 1)]);
    const tube = new TubeGeometry(curve, 56, radius, 8);
    mesh(cables, new MeshStandardMaterial({ color }), tube, 0, 0, 0);
    return points => {
      curve.points = points;
      curve.updateArcLengths();
      bend(tube, curve);
    };
  }
  const filament = line(0xf1eadc, 2),
    cable = line(0x111114, 2.5);
  const clips = [0, 1, 2].map(() => box(cables, clipMat, 0, 0, 0, 8, 13, 7, 1.8));
  let lastX, lastZ;
  return () => {
    const x = printer.axes.X.position - 128,
      z = 143 - printer.axes.Y.position - printer.overtravel;
    if (x === lastX && z === lastZ) return;
    lastX = x;
    lastZ = z;
    const v = (...a) => new Vector3(...a);
    const start = v(x, ptfeHeight, z),
      end = v(-138, 440, -199);
    // Take up slack with an outward bow as the carriage nears the back.
    const loop = bow => [
      start,
      v(x, 459, z - 2),
      v(0.88 * x + bow * 0.47, 490, z * 0.88 - 19 + bow * 0.23),
      v(0.54 * x + bow, 501, z * 0.48 - 93 + bow * 0.45),
      v(0.2 * x - 26 + bow * 0.45, 491, -155 + z * 0.13),
      v(-110, 469, -190),
      end,
    ];
    let lo = 0,
      hi = 160 - 0.76 * x;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2,
        a = loop(mid);
      const length = a.slice(1).reduce((sum, p, j) => sum + p.distanceTo(a[j]), 0);
      if (length < 505) lo = mid;
      else hi = mid;
    }
    const guide = loop((lo + hi) / 2);
    filament(guide);
    const paired = guide.slice(2, 5).map(p => p.clone().add(v(0, -6, 0)));
    cable([v(x + cableSocket[0], cableSocket[1], z + cableSocket[2]), v(x - 12, 457, z - 21), ...paired, v(-44, 466, -180), v(-59, 439, -189)]);
    clips.forEach((clip, i) => {
      clip.position.copy(guide[i + 2]);
      clip.position.y -= 3;
      const tangent = guide[i + 3].clone().sub(guide[i + 1]);
      clip.rotation.y = Math.atan2(tangent.x, tangent.z);
    });
  };
}

// Sweep an elliptical section along the material samples. The top ring
// follows the nozzle. Compressed lines are wider and flatter than free
// strands. Keep the GPU buffers in place while the live end grows.
function shapeExtrusion(part, strand) {
  const path = [];
  for (let i=strand.points.length-1; i>=0; i--) {
    const p = strand.points[i], last = path.at(-1);
    if (!last || Math.hypot(p.x-last.x,p.y-last.y,p.z-last.z) > .005) path.push(p);
  }
  part.visible = path.length > 1;
  if (!part.visible) return;
  const curve = new CatmullRomCurve3(path.map(p => new Vector3(p.x,p.y,p.z)));
  curve.arcLengthDivisions = Math.max(200,path.length*2);
  const tube = part.geometry;
  const { tubularSegments:n, radialSegments:sides } = tube.parameters;
  const { position,normal } = tube.attributes;
  const up = new Vector3(0,1,0), across = new Vector3(1,0,0), high = new Vector3();
  const centre = new Vector3(), dir = new Vector3(), v = new Vector3();
  for (let i=0; i<=n; i++) {
    const t = curve.getUtoTmapping(i/n);
    curve.getPoint(t,centre);
    curve.getTangent(t,dir);
    const u = t*(path.length-1), k = Math.min(path.length-2,Math.floor(u));
    const a = path[k], b = path[k+1];
    const w = a.w+(b.w-a.w)*(u-k), h = a.h+(b.h-a.h)*(u-k);
    centre.y = Math.max(centre.y,h);
    if (Math.abs(dir.y) < .95) across.crossVectors(up,dir).normalize();
    high.crossVectors(dir,across).normalize();
    across.crossVectors(high,dir).normalize();
    for (let j=0; j<=sides; j++) {
      const angle = 2*Math.PI*j/sides, index = i*(sides+1)+j;
      const x = -Math.cos(angle), y = Math.sin(angle);
      v.copy(across).multiplyScalar(x/w).addScaledVector(high,y/h).normalize();
      normal.setXYZ(index,v.x,v.y,v.z);
      v.copy(centre).addScaledVector(across,x*w).addScaledVector(high,y*h);
      position.setXYZ(index,v.x,v.y,v.z);
    }
  }
  position.needsUpdate = normal.needsUpdate = true;
  tube.computeBoundingSphere();
}

function manualStrands(bed, printer) {
  const root = mount(bed, 'Manual extrusion');
  const pieces = new Map();
  const drop = new SphereGeometry(1,24,12);
  const axis = new CatmullRomCurve3([new Vector3(),new Vector3(0,1,0)]);
  return () => {
    for (const [s, part] of pieces) {
      if (printer.strands.includes(s)) continue;
      part.removeFromParent();
      for (const blob of part.userData.blobs) blob.removeFromParent();
      part.geometry.dispose();
      part.material.dispose();
      pieces.delete(s);
    }
    for (const s of printer.strands) {
      let part = pieces.get(s);
      if (part && part.userData.time === s.time) continue;
      if (!part) {
        const tube = new TubeGeometry(axis,384,s.diameter/2,8);
        part = mesh(root,plastic(s.filament),tube,0,0,0);
        part.userData.loose = true;
        part.userData.blobs = [];
        pieces.set(s,part);
      }
      shapeExtrusion(part,s);
      s.blobs.forEach((b,i) => {
        const blob = part.userData.blobs[i] ??= mesh(root,part.material,drop,0,0,0);
        blob.userData.loose = true;
        blob.scale.set(b.w,b.h,b.w);
        blob.position.set(b.x,b.h,b.z);
      });
      part.userData.time = s.time;
    }
  };
}

// Keep each winding inside the same contact envelope used in the chute.
function curlGeometry(phase) {
  const path = Array.from({length:241}, (_,i) => {
    const a = i*(.275+.014*Math.sin(phase)), h = i/120-1;
    const y = 4.6*h + (1-h*h)*(.8*Math.sin(1.17*a+phase)+.4*Math.sin(2.3*a));
    const r = Math.sqrt((purge.radius-.32)**2-y*y)*(.79+.2*Math.sin(1.63*a+phase));
    return new Vector3(r*Math.sin(a),y,r*Math.cos(a));
  });
  const strand = new TubeGeometry(new CatmullRomCurve3(path),480,.31,8);
  // Close both cut ends, visible when the strand fills the inspector.
  const indices = Array.from(strand.index.array);
  const end = strand.attributes.position.count-9;
  for (let i=1; i<7; i++) indices.push(0,i+1,i,end,end+i,end+i+1);
  strand.setIndex(indices);
  strand.computeBoundingSphere();
  return strand;
}

function purgeMesh(base, printer, targets) {
  const group = mount(base, 'Purge waste');
  const strand = curlGeometry(0);
  const growing = mesh(group, plastic(printer.filament), strand.clone(), purge.x, purge.tip - 5, purge.z);
  const pieces = new Map(), shapes = [strand];
  // An invisible pick surface fills the gaps between the fine strands.
  const grip = new SphereGeometry(purge.radius,12,8);
  let last, pile;
  function update() {
    const swap = printer.run?.purgeFraction(printer.fraction);
    const fraction = swap || printer.prime/purge.duration;
    growing.visible = fraction > 0 && fraction < 1 && printer.overtravel > 0;
    if (growing.visible) {
      const strandFilament = printer.run?.purge?.filament ?? printer.purgeFilament;
      if (last !== strandFilament) {
        last = strandFilament;
        growing.material.dispose();
        growing.material = plastic(last);
      }
      growing.geometry.setDrawRange(0, 3 * Math.ceil(strand.index.count * fraction / 3));
      growing.position.y = purge.tip - 4.5;
      growing.rotation.z = Math.PI;
    }
    // Releases append. Removal or restoration replaces the array, even
    // if a new release brings the count back up before the next frame.
    if (pile !== printer.waste) {
      pile = printer.waste;
      const active = new Set(printer.waste);
      for (const [p,object] of pieces) {
        if (active.has(p)) continue;
        targets.delete(object);
        object.removeFromParent();
        object.material.dispose();
        pieces.delete(p);
      }
    }
    for (const p of printer.waste) {
      let object = pieces.get(p);
      if (!object) {
        const variant = (p.id-1)%6;
        const shape = shapes[variant] ??= curlGeometry(variant);
        object = mesh(group,plastic(p.filament),shape,0,0,0);
        object.userData.loose = true;
        mesh(object,object.material,grip,0,0,0).layers.set(1);
        targets.set(object,{object,kind:'purge',component:p});
        pieces.set(p,object);
      }
      object.position.set(p.x,p.y,p.z);
      object.rotation.set(p.spin,p.spin*.38,Math.PI + p.spin*.15*Math.sin(p.id*2.4));
    }
  }
  return { update, pieces };
}

export function bindPrinter(model, printer) {
  const { spec, lid } = printer;
  const node = name => model.getObjectByName(name);
  const base = node(spec.base),
    ams = node(spec.ams.node);
  const targets = new ControlTargets(printer);
  function control(object, kind, component) {
    targets.set(object, { object, kind, component });
  }
  const moves = Object.values(printer.axes).map(axis => {
    const { initial, slide } = axis.spec;
    const object = node(slide.node);
    object.userData.axis = axis.spec.id;
    control(object, 'travel', axis);
    const origin = object.position[slide.axis];
    return () => {
      object.position[slide.axis] = origin + (axis.position - initial) * slide.sign * mm;
    };
  });
  const [link] = lid.spec.links,
    hood = node(link.node);
  control(hood, 'panel', lid);
  const spools = spec.ams.slots.map((_, index) => {
    const spool = node('Spool' + (index + 1));
    control(spool, 'spool', { index, get label() { return filamentLabel(printer.filaments[index]); } });
    return bindFilament(printer, index, spool, ams);
  });
  const rear = node('RearHolder');
  spools.push(bindFilament(printer, spools.length, node('ExternalSpool'), rear));
  node('FeedLoop').visible = false;
  const cables = feedLoop(base, printer);
  const flex = bindPlate(node, printer, control);
  const hardware = bindHardware(node,printer,control);
  const deposit = samplePrint(node('SteelSheet'), printer);
  const sliced = bindSlicedPrint(node('Print'),printer);
  const { updateParts, partMesh } = bindParts(base, printer.parts, targets, stock =>
    stock.path ? sliced.finish(stock) : finishedPrint(stock));
  const waste = purgeMesh(base, printer, targets);
  const strands = manualStrands(node('SteelSheet'), printer);
  const display = bindDisplay(printer, node, control);
  const gantry = node('Gantry');
  function update(opening = lid.value) {
    ams.visible = printer.ams;
    hood.rotation[link.axis] = link.angle(opening);
    rear.visible = !printer.ams;
    for (const move of moves) move();
    gantry.position.z -= printer.overtravel * mm;
    hardware();
    cables();
    flex();
    deposit();
    sliced.update();
    updateParts();
    display();
    waste.update();
    strands();
    for (const updateReel of spools) updateReel();
    model.updateMatrixWorld(true);
  }
  update();
  const monitor = chamberMonitor(node('ChamberCamera'),printer,update);
  return { node, base, targets, update, monitor,
    partMesh: part => part.kind === 'purge' ? waste.pieces.get(part) : partMesh(part) };
}
