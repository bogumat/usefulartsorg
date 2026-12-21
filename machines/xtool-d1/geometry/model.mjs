// Grey D1 with the replacement 40 W X-axis. Millimetres, front = +Z.
// Reference drawings, inferred dimensions and rebuild commands in machines/xtool-d1/README.md.
import * as T from 'three';
import { finish, group, put, box, cyl, wire, ring, label, pi, tau, save } from '../../../tools/model-kit/model-kit.mjs';
import { sides, blue, lip, dark, gold, edge, red, steel, silver, screw, black, rubber, nylon,
  white, yellow, hose, bolt, wheel, stepper, drive, plate, turned, polygon, wordmark } from './hardware.mjs';
import { mountHead } from './head.mjs';
import { honeycomb } from './honeycomb.mjs';
import { services, serviceRadii, railOffset, panel } from '../simulation/routes.js';

const root=group(null,'D1'), chassis=group(root,'Chassis');
const board=finish('Controller PCB',0x25282b,.22,.49);
const copper=finish('Plated contact',0xb7813c,.69,.31);
const light=finish('Indicator',0xe6f8ff);
light.emissive.setHex(0x9edaff);

function frame() {
  // Front and rear members are inward-facing folded channels. End
  // sections of the Y rails nest between the upper and lower flanges.
  for(const f of sides) {
    const depth=f===1?54:26, z=f*(295-depth/2);
    for(const h of [25,87]) box(chassis,blue,0,h,z,600,2,depth,.65);
    box(chassis,blue,0,56,f*294,600,61,2,.65);
    box(chassis,lip,0,87.7,f*294.8,598,.35,.35);
    for(const s of sides) {
      const x=279*s;
      cyl(chassis,blue,x,14,279*f,13.65,20,'y',36);
      cyl(chassis,dark,x,4,279*f,13.7,1);
      cyl(chassis,rubber,x,2.09,279*f,14,3.82,'y',36);
      cyl(chassis,screw,x,.13,279*f,9.5,.24);
      cyl(chassis,dark,x,26.3,279*f,6,.6);
      bolt(chassis,s*293,88,f===1?247:-275,'y',1,3,silver);
      for(const h of [29,83]) bolt(chassis,295*s,h,295*f,'z',f,3);
      bolt(chassis,s*279,29,295*f,'z',f,3);
      if(f===-1) bolt(chassis,s*287,56,-295,'z',-1,3.1,silver);
    }
  }
  wordmark(chassis,-231,88.08,267,75,true);
  for(const s of sides) {
    const x=300*s;
    box(chassis,blue,299*s,56,0,2,59.7,586,.6);
    for(const h of [32,80]) bolt(chassis,x,h,252,'x',s,2.3);
    box(chassis,dark,300*s,56,-265,.16,5,12,.08);
    bolt(chassis,x,56,-267.5,'x',s,3.4);
    // Recessed 2GT runs are between the two chrome raceways.
    box(chassis,dark,297.7*s,56,0,.65,52,580);
    for(const t of sides) {
      box(chassis,blue,290*s,56+t*30.9,-14,20,2.2,509.7,.6);
      box(chassis,lip,280*s,56+t*31.4,-14,.34,.6,508);
      box(chassis,blue,290*s,56+t*25.3,0,20,7.5,583,.45);
      box(chassis,blue,288*s,56+t*15,0,14,3,578,.4);
      box(chassis,dark,282*s,56+t*14.5,0,2,1.6,578);
      cyl(chassis,steel,282*s,56+t*23,0,2.5,580,'z',16);
    }
    drive(chassis,s*288,56,0,1110,s);
    box(chassis,blue,s*288,56,-281,15,19,6,1.5);
    cyl(chassis,silver,287*s,56,-285,1.9,17,'z',12);
    for(const h of [32,80]) box(chassis,blue,290*s,h,-280,18,11,22,1);
  }
}

function controller() {
  // One motor on the left, one split coupling, and a common front shaft.
  const shaft=group(chassis,'YDrive',0,56,267.5);
  stepper(shaft,-258,0,0,'x',40);
  const axle=group(shaft,'CrossShaft');
  cyl(axle,steel,0,0,0,2.65,578,'x');
  for(const x of [-277,277]) cyl(shaft,silver,x,0,0,6.5,7,'x');
  for(const x of [-226,-213.7]) {
    cyl(axle,silver,x,0,0,9,12,'x');
    cyl(axle,black,x,8.9,0,2.6,.3);
    bolt(axle,x,9.1,0,'y',1,2);
  }
  box(chassis,white,-253,34,267.5,16,4.5,6,.5);
  const pcb=group(chassis,'Mainboard',209,68,266);
  box(pcb,board,0,0,0,159,1.6,47,.7);
  for(const x of [-72,0,72]) for(const z of [-19,19]) {
    cyl(pcb,silver,x,9.5,z,2.2,17.5,'y',8);
    bolt(pcb,x,-.85,z,'y',-1,2.45);
  }
  for(const x of [-60,-30,4,39]) {
    box(pcb,screw,x,2,4,15,2,14,.7);
    for(let i=-3;i<=3;i++) for(const t of sides) {
      box(pcb,steel,x+2*i,1.5,4+8*t,.6,1,2);
      box(pcb,copper,x+2*i,-.9,4+8*t,.65,.25,1.2);
    }
  }
  for(const x of [48,60]) {
    cyl(pcb,black,x,8,-9,5,14);
    cyl(pcb,silver,x,15,-9,4.4,.3);
  }
  box(pcb,silver,-8,2.4,-5,25,3.5,18,.7);
  box(pcb,black,-31,1.4,-17,17,1.6,9);
  cyl(pcb,black,-57,5,-5,6,8);
  for(const [x,n,mat] of [[-13,4,yellow],[3,4,red],[26,9,white]]) {
    box(pcb,mat,x,-4,18,3+n*2.4,7,7,.6);
    for(let i=0;i<n;i++) {
      const u=x+(i-(n-1)/2)*2.4;
      box(pcb,black,u,-7.6,18,1.55,.4,2);
      box(pcb,steel,u,-1,12,1.1,.35,1.5);
      wire(pcb,rubber,[[u,-7,18],[u,-11,18],[x+(u-x)*.6,-17,18],[x,-21,17]],.78,6);
    }
  }
  // The motor harness is tied to the lower fold, underneath the shaft.
  wire(chassis,rubber,[[-253,32,267.5],[-244,30,274],[-183,30,278],
    [-20,30,278],[125,30,278],[182,35,281],[196,47,283]],2.7,56);
  for(const x of [-175,-30,112]) {
    box(chassis,black,x,29,278,3,7,8,.75);
    for(const z of [274,282]) cyl(chassis,dark,x,24,z,1.3,.2);
  }
  wire(chassis,nylon,[[235,47,283],[248,36,281],[262,29,266],[264,21,236],[265,19,131]],3.5);
  wire(chassis,nylon,[[212,47,283],[223,39,280],[247,35,277],[260,31,268]],2.05);
  for(const z of [226,132]) {
    box(chassis,rubber,265,22,z,9,11,3,1.3);
    box(chassis,rubber,275,25,z,17,2.5,3,.5);
    bolt(chassis,282,23.7,z,'y',-1,1.75);
  }
  // Right-angle aerial on the underside of the front flange.
  cyl(chassis,copper,250,20,279,4.4,9,'y',6);
  cyl(chassis,rubber,250,14,279,5,7);
  cyl(chassis,rubber,240,13,279,5.6,22,'x');
  cyl(chassis,rubber,217,13,279,5.55,24,'x',20,3.6);
  cyl(chassis,black,228,13,279,5.6,1,'x');
}

function controls() {
  // Concentric turning marks and a fine radial brush on the push button.
  cyl(chassis,black,248,88,267,11.6,.25,'y',48);
  const start=group(root,'StartButton',248,88,267);
  turned(start,steel,0,0,0,[[11.1,-1.4],[11.1,1],[10.7,1.45],[0,1.45]],'y',64);
  const face=new T.CircleGeometry(10.5,80).toNonIndexed();
  const tint=[];
  for(let i=0;i<80;i++) {
    const v=.29+.7*Math.pow(Math.cos(tau*i/40+.5),2)+.06*Math.cos(i*8);
    for(let j=0;j<3;j++) tint.push(v,v,v);
  }
  face.setAttribute('color',new T.Float32BufferAttribute(tint,3));
  const spun=finish('Spun aluminium',0xe3e7ee,.67,.32);
  spun.vertexColors=true;
  put(start,spun,face,0,1.5,0,-pi/2);
  for(const r of [7,9.9]) ring(start,steel,0,1.5,0,r,.06,'y');
  cyl(chassis,dark,218,88,267,2,.3);
  cyl(chassis,light,218,88.22,267,1.45,.35);

  // Side-mounted rocker, DC barrel and shielded USB-B socket.
  box(chassis,black,300,72,282,2.5,19,18,1.1);
  const power=group(root,'PowerSwitch',301,72,282);
  box(power,rubber,1,0,0,4.4,15.6,14,1.15);
  label(power,white,'I',3.25,4,0,.8,3,0,pi/2);
  label(power,white,'O',3.25,-4,0,3,3,0,pi/2);
  box(chassis,screw,300,72,264,1.8,12,12,.7);
  cyl(chassis,black,301,72,264,5,1.5,'x');
  ring(chassis,silver,301.8,72,264,4.6,.31,'x',24);
  cyl(chassis,steel,302,72,264,1.1,.9,'x');
  plate(chassis,silver,polygon([[-6,-5],[6,-5],[6,2.5],[3.5,5],[-3.5,5],[-6,2.5]]),300.6,72,250,2,'x',.22);
  plate(chassis,black,polygon([[-5,-4],[5,-4],[5,2],[3,4],[-3,4],[-5,2]]),301.65,72,250,.2,'x');
  box(chassis,white,301.8,72,250,.45,4,6);
  for(const f of sides) for(const s of sides) box(chassis,copper,302,72+f*2,250+s*1.4,.42,.43,.84);
  label(chassis,black,'USB',300.09,81,250,8,2.3,0,pi/2);
  label(chassis,black,'DC',300.09,81,264,5,2.3,0,pi/2);
}

function bridge(z) {
  const gantry=group(root,'LaserY',0,0,z), c=-railOffset;
  // Asymmetric bogie with a third wheel on its extended lower leg.
  for(const s of sides) {
    const bracket=polygon([[-23,37],[ -18,33],[34,33],[38,37],[38,48],
      [35,51],[21,51],[21,108],[-23,108]]);
    plate(gantry,blue,bracket,s*274,0,c,4,'x',.5);
    for(const [dz,h] of [[-13,71],[-13,41],[30,41]]) {
      wheel(gantry,282*s,h,c-dz,'x',-s);
      cyl(gantry,silver,s*276.5,h,c-dz,3.4,2,'x');
      bolt(gantry,272*s,h,c-dz,'x',-s,3.3,silver);
    }
    box(gantry,screw,s*281,62.5,c,11,8,21,.5);
    for(const dz of [-6,6]) bolt(gantry,s*272,62.5,c+dz,'x',-s,2.2);
    box(gantry,gold,270*s,93,c,4,32,43,.7);
    for(const dz of [-15,15]) bolt(gantry,276*s,102,c+dz,'x',s,3);
    if(s<0) for(const dz of [-15,15]) bolt(gantry,263*s,110,c+dz,'y',1,2);
  }
  // Open back of the gold extrusion, belt cavity, steel running surfaces.
  drive(gantry,0,93,c,1040);
  box(gantry,gold,0,93,-52.2,537,32,3.8,.6);
  for(const t of sides) {
    box(gantry,gold,0,93+t*16,c-3,538,2,40,.55);
    box(gantry,gold,0,93+t*11,-92,536,9,3,.5);
    box(gantry,edge,0,93+t*16.55,-58.4,538,1,1.4,.3);
    box(gantry,gold,0,93+t*13,-55,536,3.2,5,.3);
    cyl(gantry,steel,0,93+t*16,-55,2.5,536,'x',18);
  }
  cyl(gantry,steel,-250,93,c,2.8,32);
  bolt(gantry,-250,110,c,'y',1,3.1);
  bolt(gantry,-276,101,c,'x',-1,2.65);
  const motor=group(gantry,'XDrive',250,59,c);
  stepper(motor,0,0,0,'y',32);
  for(const s of sides) for(const t of sides) {
    cyl(motor,screw,15.5*s,18,15.5*t,2.7,5,'y',8);
    bolt(gantry,250+15.5*s,110,c+15.5*t,'y',1,1.95);
  }
  cyl(motor,silver,0,24,0,2.5,12);
  box(motor,white,0,-7,-21,16,6,4,.6);
  for(let i=0;i<4;i++) {
    const a=3*i-4.5;
    wire(motor,rubber,[[a,-7,-23],[a,-7,-31],[a,5,-34],[4,14,-31],[4,25,-28]],.92,15);
  }
  for(const x of [50,154,239]) {
    box(gantry,rubber,x,97,c-26,3,10,10,1);
    box(gantry,rubber,x,101,c-21,3,3,10);
  }
  return gantry;
}

frame();
controller();
controls();
honeycomb(root);
const x=-120, z=-82, foot=panel.top+15;
const gantry=bridge(z);
mountHead(gantry,x,foot);
const bundles=group(root,'ParkedLeads');
services(x,z,foot).forEach((points,i)=>wire(bundles,i===1?hose:nylon,points,serviceRadii[i],112));
await save(root,process.argv[2] ?? 'xtool-d1.glb');
