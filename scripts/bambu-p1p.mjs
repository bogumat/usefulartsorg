// Rebuild the shared gallery and workshop model. See machines/README.md.
// Dimensions are in mm. The front of the printer faces +Z, up is +Y.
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
const bezel = finish('LCD bezel',0x1b1c20,.12,.33);
const frame = finish('Powder coat', 0x303238, .55, .37);
const fascia = finish('Graphite', 0x46494e, .28, .38);
const dark = finish('ABS', 0x202225, .1);
const rubber = finish('Rubber', 0x101114, 0, .74);
const black = finish('Recess', 0x07090b);
const steel = finish('Steel', 0xb8c1c8, .88, .22);
const alloy = finish('Aluminium', 0x8b9197, .72, .4);
const carbon = finish('Carbon', 0x333539, .38, .27);
const brass = finish('Brass', 0xd79942, .77, .32);
const pei = finish('Textured PEI', 0x8c6d45, .68, .56);
const white = finish('Ivory', 0xeeeade);
const silver = finish('Silver', 0xbfc1c0, .23, .35);
const yellow = finish('Caution', 0xffb21d);
const lidGlass = finish('Smoked polycarbonate', 0x38414b, .46, .17, .19);
const tinted = finish('Tinted front', 0x212632, .25, .2, .42);
const lcd = finish('LCD', 0x0c1b20, .08, .64);
const light = finish('Display ink', 0x91eaff);
light.emissive.setHex(0x4a8596);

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
function screw(g, x,y,z, side=0, radius=2.65) {
  const axis = side ? 'x' : 'z';
  cyl(g, carbon, x,y,z, radius,1.1,axis,12);
  cyl(g, black, x+.6*side,y,z+(side?0:.6), radius*.51,.25,axis,6);
}
function badge(g, x,y,z, size) {
  for (const i of [-1,1]) for (const j of [-1,1]) {
    box(g, silver, x+i*size*.26,y+j*size*.26,z, size*.44,size*.44,.3);
  }
  box(g, dark, x,y,z+.18, size*1.2, size*.07,.2, 0,0,0,-.62);
}
function warning(g, x,y,z, scale) {
  const sign = new T.Shape();
  sign.moveTo(-scale/2,0).lineTo(scale/2,0).lineTo(0,scale*.84).closePath();
  put(g, yellow, new T.ShapeGeometry(sign), x,y,z);
  label(g, dark, '!', x,y+scale*.34,z+.04,scale*.12,scale*.47);
}

const printer = group(null, 'P1P');
const chassis = group(printer, 'Chassis');
// Manufacturer STEP reference, in its original assembly coordinates.
// The second chassis in the STEP is the optional printable enclosure.
const cad = JSON.parse(readFileSync(process.argv[3], 'utf8'));
function reference({positions, indices}, x, y, z) {
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions,3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo.translate(x,y,z);
}
const chassisPart = part => reference(part,-27.82,225.6,-382.76);
for (const [i,part] of cad.frame.entries()) {
  put(chassis, [0,2,9].includes(i) ? dark : frame, chassisPart(part), 0,0,0);
}
// CoreXY idlers, stepper mounts, belt returns and linear guides.
for (const s of [-1,1]) {
  box(chassis, dark, 169*s,361,0, 10,14,335,2);
  cyl(chassis, steel, 163*s,365,0, 4,348,'z');
  for (const y of [371,389]) {
    for (const x of [151,168]) box(chassis, rubber, x*s,y,0, 1.6,6,323);
    box(chassis, rubber, 0,y,-166,316,6,1.6);
  }
  for (const z of [151,-151]) {
    box(chassis, dark, 157*s,379,z, 24,48,27,3);
    for (const y of [371,389]) {
      cyl(chassis, alloy, 159*s,y,z,9,8);
      cyl(chassis, rubber, 159*s,y,z,9.4,6);
    }
  }
  box(chassis, dark, s*138,369,-169, 44,77,44,3);
  box(chassis, fascia, s*138,371,-193, 43,61,4,1);
  for (const y of [350,389]) {
    box(chassis, black, s*138,y,-195.2, 34,7,1,1);
    for(const k of [-1,1]) cyl(chassis, alloy, s*138+k*11,y,-196,3.2,2,'z',10);
  }
  for(const y of [47,65,278,328,390]) screw(chassis, s*183,y,191);
}
// Electronics cover, recessed IEC plug and illuminated power rocker.
box(chassis,dark, 63,155,-173, 179,259,34,3);
box(chassis,frame,-123,162,-174,56,249,30,3);
box(chassis,dark, -11,172,-158, 38,275,6,2);
box(chassis, rubber, 123,52,-194, 31,52,4,2);
box(chassis, black, 123,39,-196, 25,20,3,1);
box(chassis, finish('Power switch',0xb32916), 123,66,-197, 17,12,6,1,.18);
for (const x of [116,123,130]) cyl(chassis, steel, x,x===123?43:36,-198, 1.15,6,'z',6);
for(const x of [-62,-55,-48,-41,-34,-27,-20,-13,-6,1,8,15,22]) {
  for(const y of [328,334,340,346,352,358]) cyl(chassis,black,x,y,-177,1.25,2,'z',8);
}
box(chassis,frame,-20,353,-170,88,85,12,2);
for(let i=0;i<14;i++) box(chassis,frame,-59+i*6,353,-176.5,1.4,65,1);
box(chassis, black,-66,312,-195,13,9,5,1);
box(chassis,rubber,-59,439,-189,17,8,10,1);
wire(chassis,rubber,[[-59,439,-189],[-79,428,-183],[-115,417,-179],[-118,352,-185],[-117,302,-182]],2.5);
for(const y of [373,397])box(chassis,dark,-117,y,-183,9,6,9,1);
box(chassis,dark,-133,440,-193,20,13,7,2);
box(chassis,black,0,405,168,286,5,10,2);
box(chassis,silver,0,402.5,168,276,1,7);

// Open purge funnel and inclined stainless deflector. Keep the rear face
// clear of the outlet cut into the reference backplate.
const chute = group(printer, 'PurgeChute');
const smoke = finish('Chute',0x7b8181,.16,.44,.51);
function wall(x, points) {
  const side = new T.Shape(points.map(([z,y]) => new T.Vector2(-z,y)));
  const geo = new T.ExtrudeGeometry(side,{depth:2,bevelEnabled:false});
  put(chute,smoke,geo,x,0,0,0,pi/2);
}
for(const x of [-91,-46]) {
  wall(x,[[-120,313],[-154,313],[-172,248],[-191,239],[-191,144],[-120,214]]);
}
box(chute,smoke,-68,264,-120,46,99,2);
box(chute,smoke,-68,280,-162,46,68,2,0,.27);
box(chute,alloy,-68,179,-156,46,2,104,0,-pi/4);
box(chute,frame,-68,310,-119,48,4,4,1);
box(chute,frame,-68,310,-155,48,4,4,1);
for (const x of [-91,-45]) box(chute,dark,x,311,-137,4,5,39,1);
box(chute,dark,-46,310,-134,14,8,17,2);
cyl(chute,steel,-49,315,-134,1.2,18,'z');
cyl(chute,white,-49,315,-134,2.4,13,'z');
box(chute,dark,-59,299,-137,6,23,24,1);
for (const [x,z] of [[-151,149],[151,149],[0,-140]]) {
  box(chassis, dark, x,302,z, 31,21,30,2);
  cyl(chassis, alloy, x,168,z, 3.55,275);
  cyl(chassis, steel, x+(x > 0?-9:9),168,z-8, 3.7,275);
  for (const y of [37,291]) cyl(chassis, carbon, x,y,z,7,10);
  const helix = Array.from({length: 821}, (_,i) =>
    [x+3.89*Math.cos(i*tau/12), 32+i/3, z+3.89*Math.sin(i*tau/12)]);
  wire(chassis, steel, helix, .83, 820);
}

// The display is pitched 25 degrees. Retain the STEP rocker and key caps
// as separate objects, including their dished surfaces and mounting bezel.
badge(chassis, 91,442,195.25,9);
label(chassis, silver, 'Bambu Lab', 121,444,195.4,48,4.4);
label(chassis, silver, 'P1P', 105,438.5,195.4,15,4);
const display = group(printer,'Display',-81.87,441.095,209.5);
display.rotation.x = -25*pi/180;
const keys = {4:'OK',6:'Pause',7:'Pad',8:'Back'};
const caps = {};
for (const [i,part] of cad.display.entries()) {
  const geo = chassisPart(part).translate(81.87,-441.095,-209.5).rotateX(25*pi/180);
  const key=keys[i];
  const parent = key ? caps[key] = group(display,'Key'+key) : display;
  put(parent,i===5 ? black : key ? dark : bezel,geo,0,0,0);
}
label(caps.OK,white,'OK',36.4,0,5.13,4.8,1.95);
label(caps.Pause,white,'II',58.5,11.5,5.02,2,3);
wire(caps.Back,silver,[[57,-12.8,5.06],[60,-12.6,5.06],[60,-11,5.06],[57,-10.8,5.06]],.24,10);
for(let i=0;i<4;i++){
  const a = pi*i/2;
  const arrow=new T.Shape();
  arrow.moveTo(1,0).lineTo(-.8,1).lineTo(-.8,-1).closePath();
  put(caps.Pad,white,new T.ShapeGeometry(arrow),36.4+10*Math.cos(a),10*Math.sin(a),5.8,0,0,a);
}
const still = group(display,'StillLCD');
box(still,lcd,-24.45,0,4.12,66,22,.12);
label(still,light,'25/0 C       25/0 C',-29,7,4.25,43,3);
label(still,light,'100%',-45,1,4.25,11,3);
label(still,light,'Ready to print',-34,-5,4.25,34,3);
for(let i=0;i<4;i++)box(still,light,-55,8-i*5,4.25,2.8,2.8,.08);
box(still,light,-27,-9,4.25,42,.5,.06);

// The bed's local zero is the top of the spring steel sheet at its centre.
const bed = group(printer, 'Bed', 0,125,15);
box(bed, dark, 0,-14,0, 250,11,250,5);
box(bed, silver, 0,-8,0, 262,13,262,5);
box(bed, dark, 0,-1.8,0, 258,2,258,1);
box(bed, pei, 0,-.45,0, 257,.9,257,.45);
box(bed, pei, 0,-.5,132, 60,.9,10,.4);
label(bed, dark, 'Bambu Textured PEI Plate', 0,.05,121,95,4,-pi/2);
label(bed, dark, '256 x 256 x 256 mm', -19,-8,131.1,68,5);
warning(bed, -116,-11,131.1,8);
label(bed, dark, 'HOT SURFACE', -91,-8,131.1,33,3);
for (const s of [-1,1]) {
  box(bed, dark, s*136,-11,123, 38,14,20,3);
  cyl(bed, dark, s*151,-10,134, 12,19);
  cyl(bed, brass, s*151,0,134, 8,2);
  cyl(bed, dark, s*99,-22,105, 15,7);
  cyl(bed, alloy, s*99,-26,105, 6,2);
}
box(bed, dark, 0,-10,-137, 33,19,40,3);
cyl(bed, carbon, 0,-10,-155, 13,24);
cyl(bed, brass, 0,2,-155, 8,2);

// Carbon X rails ride on the Y carriages. The nozzle is the toolhead origin.
const gantry = group(printer, 'Gantry', 0,0,70);
for (const s of [-1,1]) {
  box(gantry, dark, s*151,376,-11, 23,79,38,4);
  box(gantry, frame, s*162,366,-11, 16,32,37,3);
  for (const y of [352,402]) {
    cyl(gantry, alloy, s*150,y,-13, 8,15,'x');
    screw(gantry, s*151,y,8);
  }
}
for (const y of [352,402]) cyl(gantry, carbon, 0,y,-13, 5.1,299,'x',32);
for (const y of [370,388]) {
  box(gantry, rubber, 0,y,-21,302,6,2);
  for (let i=-48; i<=48; i++) box(gantry, frame, 3*i,y,-19.7,1,6,.7);
}
const head = group(gantry, 'Toolhead', 0,316);
box(head, dark, 0,57,-9, 59,98,39,5);
box(head, carbon, 0,56,13, 57,88,26,6);
box(head, white, 0,62,21, 57,77,25,7);
box(head, dark, 0,99,12, 38,5,15,2);
box(head, carbon,0,54,-27,55,87,11,3);
for(const x of [-22,22]) for(const y of [17,89]) cyl(head,black,x,y,-32.7,2,.8,'z',8);
for(let i=0;i<6;i++) for(let j=0;j<3;j++) cyl(head,black,-6+j*4,20+i*4,-32.7,1.3,.7,'z',10);
box(head, rubber,-13,100,-23,10,17,10,2);
for (const s of [-1,1]) {
  box(head,dark,s*16,13,8,10,16,22,2,0,0,-s*.32);
  box(head,black,s*11,7,5,8,4,12,1,0,0,-s*.32);
}
box(head, frame, 0,18,12, 48,17,20,3);
box(head, dark, 0,10,0, 15,14,13,2);
cyl(head, brass, 0,3,0, 4,6,'y',12,.55);
cyl(head, carbon, 0,54,33, 17,2,'z',48);
cyl(head, black, 0,54,34, 15.2,1.5,'z',48);
const fan = group(head,'Blower',0,54,35);
for (let i=0; i<24; i++) {
  const a = i*tau/24;
  box(fan, frame, 14*Math.cos(a),14*Math.sin(a),-.1,5,.8,.6,0,0,0,a+.45);
}
cyl(fan, frame, 0,0,0, 12.5,2,'z',40);
cyl(fan, dark, 0,0,1, 11.6,.25,'z',40);
cyl(fan, carbon, 6,0,1.2, .45,.2,'z',8);
label(head, dark, 'Bambu Lab', 0,85,33.6,34,4.6);
box(head, alloy, -33,67,8, 7,32,8,2);
for (let i=0; i<7; i++) box(head, black, 29.6,41+i*5,3,1,2,18);
cyl(head, dark, 0,106,0, 6,11);
cyl(head, steel, 0,112,0, 4.5,3);
const loom = group(printer,'FeedLoop');
wire(loom,white,[[0,428,70],[0,455,70],[30,491,22],[41,496,-67],[-15,493,-147],[-111,470,-190],[-138,440,-199]],2);
wire(loom,rubber,[[-13,423,47],[-13,450,49],[25,484,22],[36,489,-67],[-17,485,-147],[-56,456,-186],[-59,439,-189]],2.55);
const anchor=group(printer,'PTFEAnchor',-138,440,-199);
box(anchor,frame,0,0,0,35,19,10,1,0,0,.72);
for (const s of [-1,1]) cyl(anchor,steel,9*s,-9*s,-6,2,2,'z',8);
wire(anchor,white,[[0,0,0],[-10,-12,-5],[-25,-30,-16]],2);
wire(anchor,black,[[-2,-3,-1],[-8,-10,-4]],3.7);

// P1P stand bridges the steel rails, leaving room for the clipped toolhead loom.
const ams = group(printer,'AMS', 0,525,-7);
for (const s of [-1,1]) {
  for (const z of [-100,100]) {
    box(ams,frame,s*177,-70,z,27,11,82,2);
    box(ams,frame,s*170,-5,z,27,10,79,2);
    for (const k of [-1,1]) box(ams,frame,s*173,-37,z+k*26,17,65,12,2,k*.23);
    box(ams,dark,s*173,-37,z,20,9,50,1);
  }
}
const amsPart = part => reference(part,566.9,225.8,-373.88);
// The supplied exterior envelope is solid. Split the front viewing window
// from its opaque moulding so the feeder gears remain visible.
const shell = amsPart(cad.ams[0]);
const windowFaces=[], housing=[];
const pos = shell.attributes.position, idx = shell.index.array;
for(let i=0;i<idx.length;i+=3){
  const tri=idx.slice(i,i+3);
  const front=tri.every(v=>pos.getZ(v)>124 && pos.getY(v)>8 && Math.abs(pos.getX(v))<177);
  if (tri.every(v=>pos.getY(v)>109) && Math.max(...tri.map(v=>Math.abs(pos.getX(v))))<179 && tri.some(v=>Math.abs(pos.getZ(v))<120)) continue;
  (front ? windowFaces : housing).push(...tri);
}
put(ams,tinted,shell.clone().setIndex(windowFaces),0,0,0);
put(ams,frame,shell.setIndex(housing),0,0,0);
for(const s of [-1,1]) {
  for(let i=-4;i<=4;i++) box(ams,fascia,s*184.1,64,i*24,.55,86,1);
  cyl(ams,carbon,s*168,119,131,7,6);
}
label(ams,white,'AMS',139,105,141.7,34,8);
label(ams,white,'Bambu',110,107,141.7,17,3);
label(ams,white,'Lab',106,103,141.7,9,3);
const buffer = group(ams, 'FilamentBuffer',0, -251,-196);
const body = new T.Shape();
body.moveTo(-51,22).lineTo(51,22).lineTo(51,-24).lineTo(-4,-24).lineTo(-29,-6).lineTo(-51,-6).closePath();
put(buffer, silver,new T.ExtrudeGeometry(body,{depth:13,bevelSize:1,bevelThickness:1}),0,0,-10);
box(buffer,black,0,7,-11,78,11,3,1);
cyl(buffer,steel,0,7,-13,1,65,'x');
wire(buffer,steel,Array.from({length:139},(_,i)=>[-28+i*.22,7+3*Math.sin(i*.64),-13+3*Math.cos(i*.64)]),.45,160);
for(const x of [-44,44])cyl(buffer,carbon,x,16,-11,2.7,2,'z',8);
box(buffer,dark,47,-10,-2,20,9,11,2);
box(buffer,dark,21,-23,-2,12,9,11,2);
// Separate bus cables and PTFE paths. Coordinates below are relative to the rear buffer.
wire(buffer,white,[[0,293,62],[3,285,10],[58,230,-33],[153,120,-47],[159,48,-36],[113,15,-22],[51,7,-4]],2);
wire(buffer,rubber,[[26,284,62],[38,271,4],[108,210,-14],[163,110,-20],[132,18,-9],[57,-10,-2]],2.7);
wire(buffer,rubber,[[21,-25,-3],[19,-49,-14],[-12,-54,-24],[-55,-25,-21],[-66,20,-13],[-66,38,4]],2.3);
wire(buffer,white,[[-51,7,-4],[-111,-10,-19],[-181,-9,-27],[-205,48,-29],[-194,98,-25],[-163,136,-12]],2);
box(buffer,black,-122,-12,-21,20,7,7,2,0,0,.14);

// Reusable reels with a hollow core, perforated flanges and wound filament.
function revolve(g, mat, profile, x=0, slices=64) {
  const points = profile.map(([r,t]) => new T.Vector2(r,t));
  put(g,mat,new T.LatheGeometry(points,slices),x,0,0,0,0,-pi/2);
}
// Cut the hub and ventilation pattern through the actual spool face.
const plate = new T.Shape();
plate.absarc(0,0,99,0,tau,false);
function punch(x,y,r,sides){
  const hole = new T.Path();
  for(let i=0;i<sides;i++){
    const a=-tau*i/sides, u=x+r*Math.cos(a), v=y+r*Math.sin(a);
    if(!i) hole.moveTo(u,v); else hole.lineTo(u,v);
  }
  hole.closePath();
  plate.holes.push(hole);
}
punch(0,0,36,64);
for(let row=0;row<7;row++){
  const r=48+6.5*row,count=45+row*5;
  for(let k=0;k<count;k++){
    const a=tau*(k+.5)/count;
    punch(r*Math.cos(a),r*Math.sin(a),1.58,6);
  }
}
const flange = new T.ExtrudeGeometry(plate,{depth:3,bevelEnabled:false,curveSegments:48}).translate(0,0,-1.5);
for (const [i,colour] of [0xeee3d2,0x07a451,0x134acf,0xf3370d].entries()) {
  const x = (i-1.5)*85;
  const spool = group(ams,'Spool'+(i+1),x,114,-13);
  const strand = finish('PLA'+(i+1),colour,.06,.36);
  const wrap = [[39,-31],[89,-31]];
  for (let j=0; j<31; j++) wrap.push([90,-30+j*2],[89,-29+j*2]);
  wrap.push([39,31],[39,-31]);
  const winding = new T.LatheGeometry(wrap.map(([r,t]) => new T.Vector2(r,t)), 80);
  const shade = [];
  for (let j=0; j<winding.attributes.position.count; j++) {
    const value = wrap[j%wrap.length][0] === 89 ? .53 : 1;
    shade.push(value,value,value);
  }
  winding.setAttribute('color',new T.Float32BufferAttribute(shade,3));
  const wound = strand.clone();
  wound.vertexColors = true;
  wound.name += ' winding';
  put(spool,wound,winding,0,0,0,0,0,-pi/2);
  revolve(spool,silver,[[27,-34],[39,-34],[39,34],[27,34],[27,-34]]);
  for (const side of [-1,1]) {
    put(spool,white,flange.clone(),side*32,0,0,0,pi/2);
    for (const r of [32,42,93,98]) ring(spool, silver, side*33.6,0,0,r,.7);
    for (let k=0; k<5; k++) {
      const a = tau*k/5;
      box(spool,white,side*33.7,65*Math.cos(a),65*Math.sin(a),.5,49,4,0,a);
    }
  }
  for (const z of [-85,59]) {
    cyl(ams, rubber, x,32,z, 12,71,'x');
    cyl(ams, steel, x,32,z, 4,82,'x');
  }
  // First-stage feeder, brass reduction wheels and coloured feed to its inlet.
  wire(ams,white,[[x,33,97],[x,17,67],[x,11,15],[x*.72,10,-61],[x*.18,20,-111]],2,22);
  box(ams, dark, x,43,103, 59,63,43,6,-.17);
  box(ams, fascia, x,41,122, 56,47,9,4,-.17);
  box(ams, carbon, x,77,101, 48,31,33,5);
  for (const side of [-1,1]) {
    cyl(ams, brass,x+side*10,78,119,9,4,'z',18);
    cyl(ams, dark,x+side*10,78,122,5,3,'z');
    cyl(ams, steel,x+side*10,78,124,2,2,'z');
  }
  box(ams, tinted,x,79,124, 48,27,5,2);
  cyl(ams, silver,x,95,106, 6,10);
  cyl(ams, silver,x,100,106, 9,3);
  wire(ams, strand, [[x,167,58],[x,153,82],[x,124,103],[x,101,106]],1.1,16);
  box(ams, light, x,91,127, 14,2.8,2,1);
  label(ams, silver, String(i+1),x,50,126.1,6,8,-.17);
}
box(ams,dark,0,23,-117,71,26,34,3);
for(const [x,y,r] of [[0,42,3.1],[26,33,4.1]]) cyl(ams,rubber,x,y,-140,r,10,'z',12);
// Hinge axis lies on the rear flange of the measured lid.
const hood = group(ams,'AMSLid',0,117,-129);
for (let i=1;i<4;i++) put(hood,i===2 ? lidGlass : i===3 ? silver : tinted,amsPart(cad.ams[i]),0,-117,129);
for (const s of [-1,1]) cyl(hood,dark,s*128,0,0,5,52,'x');

// External feed hangs by the inside of the spool bore on a slotted bracket.
const rear = group(printer,'RearHolder',-133,301,-194);
box(rear,frame,0,0,0,54,13,3,2);
for(const s of [-1,1]) {
  cyl(rear,steel,s*21,0,-2,2.2,1,'z',8);
  box(rear,frame,s*10,0,-49,4,4,98,1);
}
for (const z of [-9,-45,-94]) box(rear,frame,0,0,z,23,4,5,1);
box(rear,frame,0,-3,-98,31,6,4,1);
box(rear,frame,0,4,-98,31,4,4,1);
for(const s of [-1,1]) box(rear,frame,14*s,1,-98,4,10,4,1);
const rearReel=group(rear,'RearReel',0,-25,-53);
rearReel.rotation.y=-pi/2;
const external=group(rearReel,'ExternalSpool');
batches.set(external,batches.get(ams.getObjectByName('Spool1')));
wire(rear,white,[[-30,109,-21],[-51,85,-34],[-76,45,-51],[-88,-6,-53]],.875,22);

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
const output = await new GLTFExporter().parseAsync(printer, {binary:true});
writeFileSync(process.argv[2] ?? 'bambu-raw.glb', new Uint8Array(output));
