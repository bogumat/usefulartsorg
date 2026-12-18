// Author in millimetres, export in metres. One set of batches per model.
import { readFileSync, writeFileSync } from 'node:fs';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const mm = .001, pi = Math.PI, tau = 2*pi;
const font = new FontLoader().parse(JSON.parse(readFileSync(
  'node_modules/three/examples/fonts/helvetiker_bold.typeface.json', 'utf8')));
function finish(name, color, metalness = 0, roughness = .5, opacity = 1) {
  return new T.MeshStandardMaterial({ name, color, metalness, roughness, opacity,
    transparent: opacity < 1, side: opacity < 1 ? T.DoubleSide : T.FrontSide });
}
function group(parent, name, x=0, y=0, z=0) {
  const g = new T.Group();
  g.name = name;
  g.position.set(x*mm, y*mm, z*mm);
  parent?.add(g);
  return g;
}
// Bake static details into one mesh per finish and moving assembly.
const batches = new Map();
function put(g, mat, geo, x, y, z, rx=0, ry=0, rz=0) {
  geo.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz)));
  geo.translate(x, y, z).scale(mm, mm, mm);
  geo.deleteAttribute('uv');
  if (!batches.has(g)) batches.set(g, new Map());
  const materials = batches.get(g);
  if (!materials.has(mat)) materials.set(mat, []);
  materials.get(mat).push(geo.index ? geo.toNonIndexed() : geo);
}
function box(g, mat, x,y,z, w,h,d, radius=0, ...angles) {
  const geo = radius ? new RoundedBoxGeometry(w,h,d,1,radius) : new T.BoxGeometry(w,h,d);
  put(g, mat, geo, x,y,z, ...angles);
}
function cyl(g, mat, x,y,z, radius, length, axis='y', sides=24, bottom=radius) {
  put(g, mat, new T.CylinderGeometry(radius,bottom,length,sides), x,y,z,
    axis === 'z' ? pi/2 : 0, 0, axis === 'x' ? -pi/2 : 0);
}
function wire(g, mat, coords, radius, segments=32) {
  const line = new T.CatmullRomCurve3(coords.map(p => new T.Vector3(...p)));
  put(g, mat, new T.TubeGeometry(line, segments, radius, 8), 0,0,0);
}
function ring(g, mat, x,y,z, radius, thickness, axis='x', segments=48) {
  put(g, mat, new T.TorusGeometry(radius, thickness, 6, segments), x,y,z,
    axis === 'y' ? pi/2 : 0, axis === 'x' ? pi/2 : 0);
}
function label(g, mat, text, x,y,z, width,height, rx=0, ry=0) {
  const geo = new T.ShapeGeometry(font.generateShapes(text, 1), 3);
  geo.computeBoundingBox();
  const size = geo.boundingBox.getSize(new T.Vector3());
  geo.center().scale(width/size.x,height/size.y,1);
  put(g, mat, geo, x,y,z, rx, ry);
}
export { finish, group, put, box, cyl, wire, ring, label, batches, pi, tau };
export async function save(root, path) {
  for (const [g, materials] of batches) {
    for (const [mat, pieces] of materials) g.add(new T.Mesh(mergeGeometries(pieces),mat));
  }
  // GLTFExporter only needs FileReader's asynchronous ArrayBuffer method.
  globalThis.FileReader = class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer();
      this.onloadend();
    }
  };
  const output = await new GLTFExporter().parseAsync(root, {binary:true});
  writeFileSync(path, new Uint8Array(output));
  batches.clear();
}
