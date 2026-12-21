// Local coordinates are in millimetres, Y up, front towards +Z.
// Source drawings, measurements and reconstruction notes in machines/bambu-p1p/README.md.
import * as T from 'three';
import { headScale, sheetThickness } from '../simulation/dimensions.js';
import { finish, group, put, box, cyl, wire, ring, label, pi, tau } from '../../../tools/model-kit/model-kit.mjs';

const sides = [-1,1];
const shell = finish('P1 moulding',0xbdbfb9,.08,.44);
const ink = finish('Pad print',0xe5e5de,.02,.65);
const charcoal = finish('Fan shroud',0x303034,.08,.53);
const sticker = finish('Black vinyl',0x151617,.04,.68);

function solid(g, material, outline, depth, x,y,z, rx=0,ry=0) {
  const shape = Array.isArray(outline) ? new T.Shape(outline.map(p=>new T.Vector2(...p))) : outline;
  put(g,material,new T.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:12}),x,y,z,rx,ry);
}

export function mains(frame,{dark,rubber,black,steel,fascia}) {
  // The opening in frame part 9 spans X 110.65..141.95 and Y 26.4..77.0.
  const inlet = group(frame,'ACInlet',126.3,51.7,-193.35);
  inlet.rotation.y = pi;
  box(inlet,fascia,0,0,0,31.2,50.5,2.4,2);
  box(inlet,black,0,14,1.8,22,16,2.5,1);
  box(inlet,rubber,0,0,1.8,24,8.4,2,1);
  for(let i=-4;i<=4;i++) box(inlet,fascia,i*2,0,2.9,.65,5,.4);
  const rocker = group(inlet,'PowerRocker',0,14,3.1);
  const red = finish('Power switch',0xb11d0c,.14,.21);
  red.emissive.setHex(0x800900);
  box(rocker,red,0,0,0,18,12.2,5.4,1.1);
  box(rocker,ink,-4,0,2.74,3.4,.6,.12);
  ring(rocker,ink,4,0,2.77,1.62,.29,'z',24);
  solid(inlet,black,[[-13,8],[13,8],[13,-3],[8,-9],[-8,-9],[-13,-3]],2,0,-14,1);
  box(inlet,rubber,0,-14,12.5,22,14.8,21,2.7);
  for(const s of sides) for(let i=0;i<4;i++) box(inlet,dark,s*10.94,-14,8+3*i,.7,10,1.2,.3);
  for(let i=0;i<6;i++) cyl(inlet,dark,0,-14,23+2*i,6-i*.39,1.35,'z');
  wire(inlet,rubber,[[0,-14,21],[0,-14,37],[0,-18,48],[0,-34,59],[-4,-46,78],[-26,-48.1,104],[-87,-48.1,108]],3.45);
  box(inlet,sticker,55,0,.21,72,44,.35,.12);
  const lines = [
    ['Bambu Lab                 P1P',16,58,4.4],
    ['3D Printer         P1 Series',10,54,2.4],
    ['100-240 VAC       50/60 Hz',6,55,2.1],
    ['CE     UKCA     RoHS',-1,47,5.3],
    ['Bambu Lab Technology Co., Ltd.',-10,56,2.1],
    ['Designed by Bambu Lab   Made in China',-15,61,1.8],
  ];
  for(const [msg,y,w,h] of lines) label(inlet,ink,msg,55,y,.46,w,h);
  for(const y of [3,-6]) box(inlet,steel,55,y,.43,65,.27,.07);
  for(const [x,y] of [[126.3,84],[0,32],[-68,135],[-68,250],[-147,301],[0,301],[147,301],
    [-147,166],[147,166],[-147,33],[147,33]]) {
    cyl(frame,dark,x,y,-193.7,3.85,1.3,'z');
    cyl(frame,black,x,y,-194.45,2.05,.4,'z',6);
  }
}

// Reconstructed from Bambu Studio's P1P bed_model (STEEL_PLATE_V6).
// Keep a single flat contact face between the two formed edges.
export function springPlate(bed) {
  const sheet = group(bed,'SteelSheet');
  const pei = finish('Textured PEI',0xa77b40,.63,.61);
  box(group(sheet,'SheetCore'),pei,0,-sheetThickness/2,0,258,sheetThickness,243);
  const front = new T.Shape();
  front.moveTo(-129,-121.5).quadraticCurveTo(-129,-129,-121.5,-129)
    .lineTo(-59,-129).quadraticCurveTo(-57,-129,-55,-131)
    .lineTo(-49,-137).quadraticCurveTo(-47,-139,-45,-139)
    .lineTo(121.5,-139).quadraticCurveTo(129,-139,129,-131.5)
    .lineTo(129,-121.5).closePath();
  solid(sheet,pei,front,sheetThickness,0,-sheetThickness,0,-pi/2);
  const back = new T.Shape();
  back.moveTo(-129,121.5).quadraticCurveTo(-129,129,-121.5,129)
    .lineTo(-37,129).quadraticCurveTo(-35,129,-33.5,130.5)
    .lineTo(-28.5,135.5).quadraticCurveTo(-27,137,-25,137)
    .lineTo(25,137).quadraticCurveTo(27,137,28.5,135.5)
    .lineTo(33.5,130.5).quadraticCurveTo(35,129,37,129)
    .lineTo(121.5,129).quadraticCurveTo(129,129,129,121.5).closePath();
  const slot = new T.Path();
  slot.absarc(-21.05,130,1,pi/2,pi*1.5,false);
  slot.absarc(21.05,130,1,-pi/2,pi/2,false);
  slot.closePath();
  back.holes.push(slot);
  solid(sheet,pei,back,sheetThickness,0,-sheetThickness,0,-pi/2);
  const markings = group(sheet,'PlateMarkings');
  const side = group(markings,'PlateName',-120.5,0,-57);
  side.rotation.y=-pi/2;
  label(side,ink,'Bambu Textured PEI Plate',0,.065,0,106,5.2,-pi/2);
  label(markings,ink,'PLA / ABS / PETG',-4,.065,134,49,3.25,-pi/2);
  label(markings,ink,'HOT SURFACE',55,.065,134,29,2.6,-pi/2);
  for (const s of [-1,1]) box(markings,ink,12,.05,134+s*3.25,117,.035,.29);
  for(let i=0;i<3;i++) {
    const x = 34+i*1.5;
    wire(markings,ink,[[x,.09,136],[x-.4,.09,135],[x+.4,.09,133.5],[x,.09,132]],.16,8);
  }
  for (const x of [-42,-35,79,86]) {
    for (const d of sides) {
      box(markings,ink,x+d*2.35,.05,134,.5,.035,5);
      box(markings,ink,x,.05,134+d*2.35,5,.035,.5);
    }
  }
  // Optical plate identifiers by the grip.
  solid(markings,ink,[[0,0],[11,0],[5,6],[0,6]],.03,96,.04,137,-pi/2);
  solid(markings,ink,[[0,6],[11,6],[11,0],[6,0]],.03,110,.04,137,-pi/2);
  return sheet;
}

export function toolhead(gantry,m) {
  const {dark,carbon,black,rubber,steel,alloy,yellow,white,screw,warning} = m;
  const head = group(gantry,'Toolhead',0,316);
  head.scale.setScalar(headScale);
  // Carriage and middle housing stay on the two carbon tubes.
  box(head,dark,0,57,-11,50,83,27,3);
  box(head,carbon,0,58,-26,51,84,9,4);
  for(const x of [-21,21]) for(const y of [21,94]) cyl(head,black,x,y,-30.65,2.1,.65,'z',8);
  for(let i=0;i<6;i++) for(let j=0;j<4;j++) cyl(head,black,-6+j*4,24+i*4,-30.7,1.24,.7,'z',10);
  box(head,rubber,-13,100,-23,10,17,10,2);
  box(head,shell,0,97,-6,54,5,28,2);
  for (const s of sides) {
    box(head,shell,s*25.9,59,-1.8,2.6,78,23,1.2);
    for(const y of [36,86]) cyl(head,carbon,s*24,y/headScale,-13/headScale,7,9,'x',32);
    for(let i=0;i<6;i++) for(let j=0;j<5;j++) cyl(head,black,27.23*s,27+i*2.65,6-j*2.65,.79,.25,'x',8);
    for(const y of [25,94]) {
      cyl(head,shell,23*s,y,9,3.8,4,'z');
      cyl(head,steel,23*s,y,11,2.32,.5,'z');
    }
    for(const y of [30,76]) screw(head,s*19.8,y,3,0,2.35);
  }
  // PTFE collet, runout sensor, extruder and the cutter lever.
  cyl(head,dark,0,102,0,5.4,10);
  cyl(head,alloy,0,108,0,4.1,3);
  cyl(head,black,0,110.4,0,5,2.4);
  wire(head,white,[[0,102,4],[-3,93,5],[-5.5,80,7]],1.95,15);
  box(head,carbon,-4.6,62.5,6,32.5,34,10,2);
  box(head,dark,-6.2,64,11,27.5,31,3,1.3);
  box(head,alloy,-14.6,73,12,8,10,2,1);
  box(head,sticker,-3,79.8,9,12,3,6,1);
  for(const [x,y] of [[-15,54],[-15,65],[-8,74],[7,76],[-12,87],[4,87]]) screw(head,x,y,13,0,2.17);
  const gear = group(head,'ExtruderGear',-17,57,3);
  cyl(gear,yellow,0,0,0,8.3,4,'z');
  for(let i=0;i<25;i++) {
    const a=i*tau/25;
    box(gear,yellow,8.6*Math.cos(a),8.6*Math.sin(a),0,1.55,1.05,4,0,0,0,a);
  }
  solid(head,shell,[[-34,78],[-29,78],[-29,56],[-21,32],[-23,28],[-28,30],[-34,51]],7,0,0,2);
  cyl(head,steel,-24.7,32,9.8,3.6,2,'z');
  screw(head,-24.7,32,11,0,2.3);
  box(head,alloy,-23,46,5,11,3,3,1);
  // Toolhead board, individual connector bodies, retained wire bundles.
  box(head,sticker,15.5,76,6,17.3,40,3,1);
  box(head,alloy,13.5,91,9,10,6,3,.8);
  for(let i=0;i<3;i++) {
    box(head,black,17.4,83.5-i*7.7,10,11,6,6,1.2);
    for(let j=0;j<4;j++) box(head,alloy,14.1+j*2.1,82-i*7.7,13,.88,1.15,.3);
  }
  for(let j=0;j<5;j++){
    const x=14+j*1.4;
    wire(head,[ink,black,ink,alloy,rubber][j],[[x,75-(j%2)*7.7,13],[x+.6,64,14],[18+j*.9,54,11],
      [18+j*.76,45,10],[14+j*.64,38,9],[10,38,6]],.54,18);
  }
  box(head,dark,19.2,54,13,10,2,3,.7);
  box(head,sticker,1,54,12.75,16,9,.45,.2);
  warning(head,-4.6,51.7,13.02,5);
  for(const [msg,y] of [['DO NOT UNPLUG',56],['WHILE POWER',54.5],['IS ON',53]]) label(head,ink,msg,2.8,y,13.1,9,.95);
  // Two mounting bolts, finned heatsink, axial hotend fan and silicone sock.
  box(head,carbon,0,34,1,15,24,13,1.6);
  for(let i=0;i<9;i++) box(head,alloy,0,22+i*2.04,1,18,1.08,15,.4);
  box(head,dark,0,42,4,17,6,13,1);
  for(const x of [-4.1,4.1]) screw(head,x,42,10.5,0,2.6);
  box(head,black,13.5,31,0,8,23,23,1.7);
  cyl(head,carbon,17.6,31,0,10.8,1,'x',32);
  const rotor = group(head,'HotendFan',18.1,31);
  cyl(rotor,dark,0,0,0,4.2,1.8,'x');
  for(let i=0;i<9;i++){
    const a=i*tau/9;
    box(rotor,black,0,7*Math.cos(a),7*Math.sin(a),1,6,2,0,a+.35);
  }
  box(head,sticker,0,30.3,8.7,15.5,17,.42,.2);
  const hot = new T.Shape();
  hot.moveTo(-7,25).lineTo(7,25).lineTo(0,37).closePath();
  put(head,ink,new T.ShapeGeometry(hot),0,0,9);
  for (const x of [-1.7,0,1.7]) {
    wire(head,sticker,[[x,27,9],[x-.4,28,9],[x+.4,29.5,9],[x,31,9]],.27,10);
  }
  box(head,sticker,0,26.5,9,7,.47,.2);
  label(head,ink,'CAUTION HOT',0,23.5,9,12,1.35);
  cyl(head,steel,0,18,0,3.6,7);
  box(head,rubber,0,11,0,13.4,14,12.5,2.1);
  box(head,charcoal,0,11,6.27,6,6,.25,.12);
  cyl(head,steel,0,2.5,0,3.05,4.85,'y',24,.64);
  cyl(head,black,0,.05,0,.2/headScale,.1);
  housing(head,m);
  return head;
}

// The magnetic front housing carries the radial part fan and both outlets.
// Model the inlet as a through-hole so the impeller is visible at an angle.
function housing(head,{black,carbon,dark,rubber,steel,alloy,screw}) {
  const cover = group(head,'FrontCover',0,0,24);
  const g = group(cover,'FanHousing',0,0,-24);
  const outline = new T.Shape();
  outline.moveTo(-27,24).lineTo(-27,89).quadraticCurveTo(-27,100,-17,100)
    .lineTo(17,100).quadraticCurveTo(27,100,27,89).lineTo(27,24).closePath();
  const opening = new T.Path();
  opening.absarc(0,54,14.9,0,tau,false);
  outline.holes.push(opening);
  const face = new T.ExtrudeGeometry(outline,{depth:3.6,bevelThickness:1,bevelSize:1.2,bevelSegments:5,curveSegments:24});
  put(g,shell,face,0,0,31);
  label(g,charcoal,'Bambu Lab',0,84,35.71,33.5,4.25);
  box(g,shell,0,98.7,22.2,39,3.3,20,1.5);
  for(const s of sides) {
    // Triangular openings above the perforated side panels.
    const wall = new T.Shape();
    wall.moveTo(-31,24).lineTo(-31,87).quadraticCurveTo(-31,99,-20,99)
      .lineTo(-11.65,99).lineTo(-11.65,24).closePath();
    for (const corners of [[[-26,69],[-15,69],[-15,87]],[[-27,76],[-17,94],[-25,91]]]) {
      wall.holes.push(new T.Path(corners.map(p=>new T.Vector2(...p))));
    }
    for (let i=0;i<6;i++) for (let j=0;j<5;j++) {
      const vent = new T.Path();
      vent.absarc(-26+j*2.65,30+i*2.7,.77,0,tau,false);
      wall.holes.push(vent);
    }
    solid(g,shell,wall,2,s*26.8-1,0,0,0,pi/2);
    for(const y of [25,94]) {
      cyl(g,shell,23*s,y,14,3.65,5,'z');
      cyl(g,steel,23*s,y,11.47,2.32,.45,'z');
    }
  }
  box(g,charcoal,0,49,23,47,50,16,4.5);
  cyl(g,black,0,54,31.4,15.65,1.1,'z',56);
  ring(g,dark,0,54,32.05,14.8,.62,'z');
  const fan=group(g,'Blower',0,54,33);
  for(let i=0;i<28;i++){
    const a=i*tau/28;
    box(fan,carbon,12.1*Math.cos(a),12.1*Math.sin(a),0,4.25,.83,2,0,0,0,a+.42);
  }
  cyl(fan,carbon,0,0,0,10.9,2.6,'z',48);
  cyl(fan,charcoal,0,0,1.37,10.15,.27,'z',48);
  cyl(fan,dark,0,0,1.55,1,.3,'z');
  cyl(fan,black,5,0,1.57,.47,.22,'z',10);
  // Motor label and cable socket on the back of the removed housing.
  const rear = group(g,'BlowerBack',0,0,15.1);
  rear.rotation.y=pi;
  cyl(rear,dark,0,51,0,21,1,'z',48);
  cyl(rear,ink,0,51,.52,8.4,.32,'z',48);
  for(let i=0;i<6;i++) {
    const a=i*tau/6+.25;
    box(rear,carbon,14.5*Math.cos(a),51+14.5*Math.sin(a),.85,11,.75,.8,0,0,0,a);
  }
  label(rear,black,'BAMBU LAB',0,54,.73,11,1.8);
  label(rear,black,'DC 24V',0,51,.73,8,1.6);
  label(rear,black,'BLDC',0,48,.73,6,1.4);
  for(const s of sides) screw(rear,19*s,s===1?69:32,0,0,1.8);
  box(rear,black,0,80,-4,33,8,3,1);
  box(rear,shell,-7,80,-1,8,4,4,.5);
  wire(rear,rubber,[[10,80,-2],[16,78,-1],[20,71,1],[20,59,1]],.85);
  box(g,charcoal,0,22,23.6,55,11.5,22,2.5);
  for(const s of sides) {
    const duct = [[-29,13],[-29,20],[-25,26],[-5,26],[2,20],[2,10],[-23,10]];
    solid(g,charcoal,duct,10,s*16-5,0,0,0,pi/2);
    box(g,dark,15.7*s,10,1,10,10,12,2,0,0,-s*.36);
    box(g,black,11.5*s,7,1,4.3,5,10,1,0,0,-s*.36);
    box(g,charcoal,11*s,6.3,1,4,1,11,.4,0,0,-s*.36);
  }
}
