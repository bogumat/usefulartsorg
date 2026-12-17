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
// Rolled steel base, corner feet, stamped side members and upright brackets.
box(chassis, frame, 0,18,0, 386,25,389, 9);
box(chassis, dark, 0,12,0, 382,12,386, 5);
box(chassis, fascia, 0,22,186.5, 380,22,17, 5);
box(chassis, frame, 0,32,183, 336,22,6, 2);
box(chassis, rubber, 0,30,0, 358,4,355, 2);
for (let i=-8; i<=8; i++) box(chassis, dark, i*19,32.1,-8, 6,.8,255,.4);
for (const s of [-1,1]) {
  for (const end of [-1,1]) {
    const z = 178*end;
    cyl(chassis, rubber, 170*s,4,z*.95,16,8);
    box(chassis, frame, 179*s,223,z, 26,398,30, 3);
    box(chassis, dark, 169*s,219,z, 8,389,34, 2);
    box(chassis, fascia, 190*s,218,z, 4,391,32,1);
    box(chassis, frame, 179*s,381,z, 27,70,32, 3);
    for (const y of [43,57,283,307,340,391]) {
      screw(chassis, 192*s,y,z, s);
      if (end > 0) screw(chassis, s*178,y,193);
    }
    for (const y of [69,163,255,332,378]) box(chassis, black, s*192.1,y,z-6, .4,9,3);
  }
  for (const [y,h] of [[306,21],[435,45]]) {
    box(chassis, frame, 184*s,y,0, 15,h,344,2);
    box(chassis, fascia, 192*s,y,-5, 1.5,h-12,318,.7);
    for (const z of [-144,-15,144]) screw(chassis, 193*s,y,z,s);
    box(chassis, rubber, 193*s,y,0, .5,9,6);
  }
  box(chassis, dark, 169*s,361,0, 10,14,335,2);
  cyl(chassis, steel, 163*s,365,0, 4,348,'z');
  for (const y of [371,389]) box(chassis, rubber, 157*s,y,0, 2,6,340);
  for (const z of [151,-151]) {
    box(chassis, dark, 154*s,379,z, 23,48,29,3);
    for (const y of [372,390]) cyl(chassis, alloy, 152*s,y,z,9,8);
  }
}
// Back panel, belt tensioners, purge chute, cooling vents and IEC inlet.
box(chassis, dark, 0,167,-173, 361,282,38,5);
box(chassis, fascia, 0,174,-193, 345,240,2,1);
box(chassis, dark, 84,353,-182, 75,120,19,3);
box(chassis, frame, 32,350,-182, 47,112,19,3);
box(chassis, dark, 0,171,-152, 43,280,6,2);
box(chassis, frame, 0,432,-184, 386,51,21,4);
for (const s of [-1,1]) {
  box(chassis, dark, s*136,373,-168, 52,78,47,4);
  box(chassis, fascia, s*136,376,-192, 42,55,4,2);
  for (const y of [359,392]) cyl(chassis, alloy, s*136,y,-195,4,3,'z',12);
  for (const y of [65,175,282]) cyl(chassis, dark, s*159,y,-194,2.6,1,'z');
}
box(chassis, dark, -63,263,-147, 52,103,18,4);
box(chassis, carbon, -54,208,-147, 31,28,17,4);
box(chassis, dark, -61,284,-194, 65,69,5,3);
box(chassis, black, -61,287,-197, 52,52,2,1);
box(chassis, carbon, -61,257,-201, 60,6,18,2);
for (let i=0; i<21; i++) box(chassis, black, 65+i*4,122,-194.2, 2,71,.6);
box(chassis, rubber, -133,76,-195, 52,28,4,2);
box(chassis, black, -124,76,-197, 29,20,3,1);
box(chassis, dark, -148,76,-198, 12,18,4,1,.18);
for (const x of [-131,-124,-117]) box(chassis, steel, x,x===-124?81:73,-200, 2,4,7);
label(chassis, silver, 'Bambu Lab   P1P', 100,244,-194.3,83,7,0,pi);
for (const [x,z] of [[-151,149],[151,149],[0,-140]]) {
  box(chassis, dark, x,302,z, 31,21,30,2);
  cyl(chassis, alloy, x,168,z, 3.55,275);
  cyl(chassis, steel, x+(x > 0?-9:9),168,z-8, 3.7,275);
  for (const y of [37,291]) cyl(chassis, carbon, x,y,z,7,10);
  const helix = Array.from({length: 821}, (_,i) =>
    [x+3.89*Math.cos(i*tau/12), 32+i/3, z+3.89*Math.sin(i*tau/12)]);
  wire(chassis, steel, helix, .83, 820);
}

// Front fascia and the P-series monochrome LCD with five-way keypad.
box(chassis, frame, 0,432,181, 386,51,27,6);
box(chassis, fascia, 0,432,193.4, 330,50,3,1.5);
badge(chassis, 91,442,195.1,9);
label(chassis, silver, 'Bambu Lab', 121,444,195.1,48,4.4);
label(chassis, silver, 'P1P', 105,438.5,195.1,15,4);
box(chassis, dark, -84,442,199, 116,23,11,2);
const display = group(printer, 'Display', -84,443,209);
display.rotation.x = -.24;
box(display, dark, 0,0,0, 134,37,14,5);
box(display, fascia, 0,0,6, 132,35,3,1.5);
box(display, black, -25,0,7.7, 80,32,1,.5);
box(display, lcd, -25,0,8.3, 67,22,.4);
label(display, light, '25/0 C      25/0 C', -29,6,8.6,43,3);
label(display, light, '100%      00:00', -31,0,8.6,39,3);
label(display, light, 'Ready to print', -31,-6,8.6,39,3);
for (let i=0; i<3; i++) {
  box(display, light, -55,6-i*6,8.65,3,3,.1);
  box(display, light, i*2,5+i,8.65,1.1,2+i*2,.1);
}
cyl(display, dark, 35,0,8, 15,1,'z',40);
cyl(display, frame, 35,0,9, 13,2,'z',40);
cyl(display, fascia, 35,0,10, 6,3,'z');
label(display, white, 'OK', 35,0,11.55,5,2);
for (const s of [-1,1]) {
  cyl(display, silver, 35+s*10,0,10, .75,.3,'z',8);
  cyl(display, silver, 35,s*10,10, .75,.3,'z',8);
  cyl(display, frame, 59,s*10,8.8, 4.6,3,'z');
}
label(display, silver, 'II',59,10,10.35,2,3);
label(display, silver, '<',59,-10,10.35,3,3);

// The bed's local zero is the top of the spring steel sheet at its centre.
const bed = group(printer, 'Bed', 0,125,15);
box(bed, dark, 0,-14,0, 250,11,250,5);
box(bed, alloy, 0,-8,0, 262,13,262,5);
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
box(head, silver, 0,63,21, 59,78,25,7);
box(head, frame, 0,18,12, 48,17,20,3);
box(head, dark, 0,10,0, 15,14,13,2);
cyl(head, brass, 0,3,0, 4,6,'y',12,.55);
cyl(head, carbon, 0,54,33, 19,2,'z',48);
cyl(head, black, 0,54,34, 16.6,1.5,'z',48);
for (let i=0; i<24; i++) {
  const a = i*tau/24;
  box(head, frame, 14*Math.cos(a),54+14*Math.sin(a),34.9,5,.8,.6,0,0,0,a+.45);
}
cyl(head, frame, 0,54,35, 12.5,2,'z',40);
label(head, dark, 'Bambu Lab', 0,85,33.6,34,4.6);
box(head, alloy, -33,67,8, 7,32,8,2);
for (let i=0; i<7; i++) box(head, black, 29.6,41+i*5,3,1,2,18);
cyl(head, dark, 0,106,0, 6,11);
cyl(head, steel, 0,112,0, 4.5,3);
const loom = group(printer,'FeedLoop');
wire(loom, white, [[0,428,70],[0,440,70],[16,449,49],[53,451,-57],[23,449,-126],[-34,431,-174]],2.2);
wire(loom, rubber, [[-13,416,54],[-12,437,59],[9,441,48],[44,444,-57],[20,442,-128],[-21,425,-175]],3.3);

// The two support bars and all external connections come off with the AMS.
const ams = group(printer,'AMS', 0,466,-7);
for (const z of [-108,108]) {
  box(ams, frame, 0,-4,z, 381,8,22,2);
  for (const s of [-1,1]) box(ams,rubber, s*146,3,z, 42,6,21,2);
}
box(ams, dark, 0,10,0, 362,10,278,5);
box(ams, frame, 0,15,0, 368,8,283,4);
box(ams, dark, 0,66,-137, 368,102,9,4);
box(ams, tinted, 0,66,139, 351,96,3);
for (const s of [-1,1]) {
  box(ams, carbon, 0,113,137*s, 368,6,9,3);
  box(ams, carbon, 180*s,113,0, 8,6,276,2);
}
for (const s of [-1,1]) {
  box(ams, frame, s*178,64,0, 12,104,282,6);
  box(ams, fascia, s*183.3,64,0, 2,93,239,1);
  for (let i=-4; i<=4; i++) box(ams, frame, 184.35*s,63,i*25, .8,85,1);
  box(ams, dark, s*175,65,136, 15,105,10,4);
  cyl(ams, carbon, s*167,118,132, 7,6);
}
label(ams, white, 'AMS', 139,105,141,34,8);
label(ams, white, 'Bambu', 110,107,141,17,3);
label(ams, white, 'Lab', 106,103,141,9,3);
wire(ams, white, [[0,43,-141],[0,42,-180],[17,-2,-219],[46,-75,-210],[68,-106,-196]],2.4);
wire(ams, rubber, [[32,38,-141],[37,33,-164],[85,-46,-205],[101,-109,-201],[84,-123,-190]],3);
box(ams, alloy, 54,-109,-192, 91,26,15,3);
box(ams, dark, 53,-109,-199, 67,17,8,2);
wire(ams, white, [[11,-109,-195],[-32,-109,-209],[-45,-70,-205],[-34,-35,-167]],2.3);

// Reusable reels with a hollow core, perforated flanges and wound filament.
function revolve(g, mat, profile, x=0, slices=64) {
  const points = profile.map(([r,t]) => new T.Vector2(r,t));
  put(g,mat,new T.LatheGeometry(points,slices),x,0,0,0,0,-pi/2);
}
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
    revolve(spool,white,[[36,-1.5],[99,-1.5],[100,0],[99,1.5],[36,1.5],[36,-1.5]],side*32);
    for (const r of [32,42,93,98]) ring(spool, silver, side*33.6,0,0,r,.7);
    for (let row=0; row<7; row++) {
      const r = 48+6.5*row, count = 48+row*5;
      for (let k=0; k<count; k++) {
        const a = tau*k/count;
        // Small flat inset discs suggest the ventilation holes without booleans.
        put(spool, alloy, new T.CircleGeometry(1.42,6),side*33.55,r*Math.cos(a),r*Math.sin(a),0,side*pi/2);
      }
    }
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
// Pivot just behind the drum. The smoked lid is a single thin surface so
// the reels read cleanly through it, even with the gallery's shared lighting.
const hood = group(ams,'AMSLid', 0,115,-137);
box(hood, tinted, 0,2,252, 358,3,42,1.5);
box(hood, tinted, 0,2,8, 358,3,16,1.5);
box(hood, carbon, 0,2,276, 357,5,6,2);
box(hood, silver, 0,6,269, 32,5,16,2);
const arc = new T.CylinderGeometry(109,109,356,64,1,true,-pi,pi);
put(hood,lidGlass,arc,0,0,124,0,0,-pi/2);
for (const side of [-1,1]) {
  const cover = new T.CircleGeometry(109,64,0,pi);
  put(hood,lidGlass,cover,side*178,0,124,0,side*pi/2);
  const rim = Array.from({length:41}, (_,i) => [178*side,109*Math.sin(i*pi/40),124+109*Math.cos(i*pi/40)]);
  wire(hood, carbon, rim,1.35,48);
  box(hood, carbon, side*178,2,136, 4,5,273,2);
  cyl(hood,dark,side*128,0,0,6,52,'x');
}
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
