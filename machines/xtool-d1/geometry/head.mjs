// xTool 40 W upgrade. The module origin is the shield rim on the beam
// centreline. The shell slides independently of the gauge's backing plate.
import * as T from 'three';
import { finish, group, put, box, cyl, wire, ring, label, pi, tau } from '../../../tools/model-kit/model-kit.mjs';
import { sides, black, rubber, screw, white, yellow, red, deep, silver, steel,
  bolt, plate, turned, polygon, rounded, wheel, wordmark } from './hardware.mjs';

const amber=finish('Filter',0xbb3c03,.14,.26,.43);
const rim=finish('Acrylic edge',0x9d2109,.21,.24,.82);
const vanes=finish('Fan blades',0x373439,.35,.45);

function fan(g,s) {
  // A recessed fan behind each bank of through slots.
  const x=26*s;
  box(g,black,22*s,92,0,5,52,52,3);
  ring(g,rubber,x,92,0,22.8,1.5,'x',32);
  cyl(g,rubber,x,92,0,9.5,5,'x');
  cyl(g,screw,28.6*s,92,0,5,.35,'x');
  for(let i=0;i<9;i++) {
    const a=tau*i/9;
    const blade=polygon([[7,-2],[13,-4],[19,-3],[22,1],[21,6],[18,8],[11,3],[7,3]]);
    const geo=new T.ExtrudeGeometry(blade,{depth:.8,bevelEnabled:false});
    geo.rotateZ(a).rotateY(pi/2);
    put(g,vanes,geo,x,92,0);
  }
}

function shell(g) {
  // Front return and radiused vertical edges. Side and lid vents are
  // actual cutouts, so the interior is visible at grazing angles.
  box(g,red,0,91.7,32,62,117.4,3,1.38);
  wordmark(g,0,68.5,33.54,45.3);
  box(g,deep,0,34,0,60.8,2,65,.8);
  box(g,deep,0,91,-33.2,60,114,1.6,.6);
  box(g,black,0,146,-1,59.2,3,63);
  const lid=rounded(0,0,60,65,1.6);
  for(const s of sides) {
    const panel=rounded(0,0,65,117.4,1);
    for(let i=-6;i<=6;i++) {
      const height=2*Math.sqrt(23**2-(3.72*i)**2);
      panel.holes.push(rounded(3.72*i,.3,2.4,height,1.18));
    }
    // The punched rim catches light, the inside of the slot is in shade.
    plate(g,red,panel,s*30.83,91.7,-1.2,.34,'x',.07);
    plate(g,black,panel,s*30.16,91.7,-1.2,.98,'x');
    fan(g,s);
    for(let i=0;i<16;i++) lid.holes.push(rounded(s*22,(i-7.5)*2.8,8.2,1.55,.75));
    for(let i=0;i<9;i++) box(g,screw,s*(17.5+i),148,0,.45,1.9,46);
    for(const f of sides) bolt(g,26.9*s,150.55,-.7+28.8*f,'y',1,1.95);
  }
  plate(g,red,lid,0,150.4,-.65,.3,'y',.06);
  plate(g,black,lid,0,149.72,-.65,1,'y');
  // Shoulder of the pneumatic push fitting and the dark bore.
  cyl(g,steel,-11,150.85,11,5.55,.6);
  cyl(g,white,-11,152,11,5,2.1);
  ring(g,white,-11,153,11,4,.65,'y',24);
  cyl(g,black,-11,153.08,11,3,.17);
}

function decals(g) {
  // Right-side fire caution and 1 mm engraved vernier.
  let offset=31.12;
  const onRight=(mat,shape,y,z)=>put(g,mat,new T.ShapeGeometry(shape),offset+=.04,y,z,0,pi/2);
  box(g,white,31,139,21,.18,19,18,.09);
  onRight(deep,polygon([[-6,0],[0,10],[6,0]]),137.8,21);
  onRight(white,polygon([[-4.6,.7],[0,8.6],[4.6,.7]]),137.8,21);
  onRight(deep,polygon([[-1.9,1.4],[-2.3,3.5],[-.7,2.8],[0,6],[1.5,4],[2,2],[1.1,1.4]]),137.8,21);
  label(g,black,'DO NOT LEAVE',31.15,135.7,21,13,1.03,0,pi/2);
  label(g,black,'UNATTENDED',31.15,133.8,21,12.6,1.03,0,pi/2);
  label(g,white,'mm',31.14,97,-28,4.4,1.65,0,pi/2);
  for(let i=0;i<=4;i++) {
    const l=i%2?2.9:4;
    box(g,white,31.08,89+i,-32+l/2,.13,.18,l);
    if(!(i%2)) label(g,white,String(i),31.14,89+i,-26.5,1.05,1.36,0,pi/2);
  }

  // Product label and warning panel on the opposite cheek.
  box(g,white,-31,135.2,-.4,.18,24.4,59,.09);
  label(g,black,'xTool',-31.15,143,0,15,3.9,0,-pi/2);
  for(const [i,line] of ['D1 PRO   40W','LASER MODULE','455 nm','OPTICAL OUTPUT   40W'].entries()) {
    label(g,screw,line,-31.15,139-i*3.7,-15,line.length*1.19,1.62,0,-pi/2);
  }
  for(let i=0;i<5;i++) box(g,screw,-31.15,139-2.9*i,13,.1,.45,22-i);
  box(g,white,-31,51,0,.18,29,58,.09);
  box(g,yellow,-31.15,44,0,.1,10,54);
  box(g,red,-31.16,54,-6,.13,4.6,19);
  label(g,white,'DANGER',-31.28,54,-6,14,2.5,0,-pi/2);
  label(g,black,'VISIBLE LASER RADIATION',-31.3,45.4,0,37,2,0,-pi/2);
  label(g,black,'AVOID DIRECT EXPOSURE',-31.3,42.3,0,34,1.55,0,-pi/2);
  label(g,black,'CLASS 4 LASER PRODUCT',-31.3,60.6,0,45,2,0,-pi/2);
  put(g,yellow,new T.ShapeGeometry(polygon([[-4,0],[0,6.9],[4,0]])),-31.25,50.3,-21,0,-pi/2);
  for(const z of [11,21]) {
    ring(g,red,-31.25,54,z,3.55,.32,'x',20);
    box(g,red,-31.26,54,z,.15,.6,7,0,pi/4);
  }
}

function shield(g) {
  // The light shield has an open, relieved rear edge. Tint its polished
  // edges separately from the transparent faces.
  box(g,amber,0,16.9,30,55,33.8,1.7,.35);
  const side=polygon([[-30,0],[20,0],[21,1],[23,17],[25,18],[25,34],[-30,34]]);
  for(const s of sides) {
    plate(g,amber,side,26.7*s,0,0,1.65,'x',.15);
    box(g,rim,s*26.7,17,30,1.8,34,1.9,.5);
    box(g,rim,s*26.7,.28,5,1.76,.56,50);
    box(g,deep,s*26.7,32,0,2.2,2,57,.4);
    for(const z of [-21,25]) cyl(g,screw,24*s,32,z,1.8,4);
  }
  box(g,rim,0,.28,30,54,.55,1.7);
  box(g,amber,0,25.5,-24.3,52,17,1.5);
  box(g,rim,0,17,-24.25,52,.55,1.55);

  // Threaded cap, knurled collar, taper and aperture. Emitter centres
  // agree with the two optical projectors in laser-mesh.js.
  box(g,deep,0,29,0,33,9,29,2);
  turned(g,red,0,0,0,[[2.15,7.5],[6.9,15.2],[6.9,20.5],[10,21.2],[10,24.6],[11,25]]);
  cyl(g,deep,0,22.7,0,10.4,3.7);
  for(let j=0;j<32;j++) {
    const a=tau*j/32;
    box(g,red,10.5*Math.cos(a),22.7,10.5*Math.sin(a),.54,3.5,.54,0,.22,-a);
  }
  cyl(g,screw,0,7.53,0,2.1,.16);
  cyl(g,black,0,7.38,0,1,.2);
  cyl(g,screw,0,27.6,21,4,11);
  cyl(g,red,0,22.1,21,3,.45);
  cyl(g,black,0,21.84,21,1.8,.13);
}

function slide(g) {
  const back=group(g,'RearPlate');
  box(back,red,0,85,-35,61.5,103,2,1);
  for(const s of sides) {
    box(back,deep,s*23,82,-37,13,93,2,.7);
    box(back,red,s*24,141,-34.7,12.5,17,2.5,.75);
    for(const y of [38,144]) bolt(back,s*27,y,-36.1,'z',-1,1.6,steel);
  }
  box(back,steel,30.9,92,-34.4,1.05,40,3,.3);
  box(back,screw,31.48,89,-34.5,.1,.28,3.1);
  box(back,red,0,82,-38.5,25,99,5,.5);
  box(back,deep,0,82,-41.7,31,99,2,.5);
  for(const y of [41,78,126]) bolt(back,0,y,-42.75,'z',-1,1.85);
  // The fixed connector sits above the moving plate, under a spring clip.
  box(g,black,0,141,-34.7,35,16,2);
  box(g,white,0,140,-36,33,10,2.4,.6);
  for(let i=0;i<11;i++) {
    const x=(i-5)*2.68;
    box(g,darkPin,x,141,-37.35,1.9,5.5,1);
    wire(g,black,[[x,143,-37],[x*.84,147,-37],[x*.2,151,-36]],.79,5);
  }
  box(g,white,-3,138,-38.2,11,3,1.1);
  box(g,steel,0,148.7,-39.6,34,4.5,1,.45);
  box(g,steel,0,150.8,-35.8,34,.6,7.5);
  for(const s of sides) bolt(g,18.4*s,147.6,-36.1,'z',-1,1.6);

  // Swing arm and the thin steel blade share a horizontal pivot. At
  // full extension the blade tip is 5 mm below the shield.
  const arm=group(back,'FocusArm',31.6,59,-30);
  cyl(arm,steel,1,0,0,4.25,3,'x');
  cyl(arm,red,5,0,0,4,6.5,'x');
  plate(arm,red,polygon([[-3.9,0],[3.9,0],[2.6,-13],[1.7,-16],[-2.3,-16]]),5.4,0,0,5.7,'x',.28);
  for(const y of [-11,-13]) box(arm,deep,8.2,y,0,.33,.55,5);
  bolt(arm,8.3,0,0,'x',1,2.75,silver);
  box(arm,steel,4.3,-39,0,1.2,50,3,.42);
  arm.rotation.x=-pi/2;
}
const darkPin=finish('Connector pins',0x343035,.4);

export function mountHead(gantry,x,foot) {
  const head=group(gantry,'LaserX',x);
  // Two upper bearings take the weight. A single lower eccentric
  // bearing preloads the carriage against the lower race.
  box(head,red,0,93,-47.7,62,58,5,.75);
  box(head,deep,0,93,-50.6,57,32,1);
  for(const s of sides) {
    box(head,red,s*23.6,93,-43.2,13.2,57,5,.65);
    box(head,red,s*15,93,-40.4,3.8,55,2.5,.45);
    for(const y of [70,112]) bolt(head,s*24,y,-40.6,'z',1,2.2);
    wheel(head,s*21,117,-55,'z',-1);
    bolt(head,s*21,117,-40.6,'z',1,3.1,steel);
  }
  wheel(head,0,69,-55,'z',-1);
  box(head,deep,0,93,-59,26,9,18,.8);
  const lock=group(head,'FocusLock',-36,95,-44);
  cyl(lock,steel,7,0,0,2.5,16,'x');
  cyl(lock,steel,3.7,0,0,4.6,2,'x');
  cyl(lock,red,0,0,0,5.1,7,'x');
  plate(lock,red,polygon([[-5,0],[4.8,0],[3,-14],[-3,-15]]),0,0,0,7,'x',.4);
  for(const y of [-10,-12]) box(lock,deep,-3.55,y,0,.24,.65,6.6);
  bolt(lock,-3.6,0,0,'x',-1,3,steel);
  const laser=group(head,'Diode40W',0,foot);
  shell(laser);
  decals(laser);
  shield(laser);
  slide(laser);
}
