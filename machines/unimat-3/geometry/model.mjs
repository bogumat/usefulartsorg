// EMCO Unimat 3. Model coordinate system in mm, X along the spindle,
// +Y up and +Z towards the operator. The ways are at Y=41 and the centre
// line at Y=87, Z=30. See README.md for references and reconstruction notes.
import * as T from 'three';
import { box, cyl, group, pi, ring, tau, label } from '../../../tools/model-kit/model-kit.mjs';
import { path, hole, slab, turn, thread, socket, knurl, surface, paint, black,
  chrome, cast, dark, silver, steel, machined, ink, brass } from './hardware.mjs';
import { headstock } from './headstock.mjs';
import { dial } from './plates.mjs';
import { print, saveLathe } from './export.mjs';

const base=group(null,'Unimat',0,55,0);

function bed(g) {
  // Open ladder casting, with relieved webs between the feet.
  const wall=new T.Shape();
  wall.moveTo(-169,1).lineTo(-93,1).lineTo(-93,9).quadraticCurveTo(-93,15,-87,15)
    .lineTo(117,15).quadraticCurveTo(123,15,123,9).lineTo(123,1)
    .lineTo(178,1).lineTo(178,34).lineTo(-169,34).closePath();
  for(const z of [4,56]) {
    slab(g,paint,wall,'z',z-5,z+5,1);
    box(g,cast,4.5,34.85,z,349,2.3,10.8,.26);
    box(g,silver,4.5,38.5,z,349,5,12.6,.31);
  }
  for(const x of [-164,-105,-50,14,76,130,173]) {
    box(g,paint,x,20,30,11,10,43,1.2);
    if(x===-164 || x===173) {
      box(g,paint,x,3,30,11,6,43,.68);
      for(const z of [12,48]) box(g,paint,x,10,z,11,11,6,.8);
    }
  }
  // Rear locating V for the optional milling column.
  slab(g,paint,[[-26,2],[-26,-22],[-11,-22],[0,-12],[11,-22],[26,-22],[26,2]],'y',15,32,1.4);
  box(g,paint,0,18,-7,16,7,27,1.2);
  for(const [x,w] of [[-137,24],[171.5,15]]) {
    slab(g,paint,[[59,11],[79,11],[83,15],[83,31],[79,35],[59,35]],'x',x-w/2,x+w/2,1.12);
    cyl(g,steel,x+w/2,23,75,6.4,1.2,'x');
    cyl(g,dark,x+w/2+.62,23,75,4.8,.32,'x');
  }
  // Fixed index above the graduated lead screw collar.
  box(g,black,173.8,36.2,73.3,10.2,.25,10.8);
  box(g,silver,174,36.36,75,10,.16,.42);
  slab(g,silver,[[174,73],[178.6,75],[174,77]],'y',36.36,36.49);
  const lead=group(g,'LeadWheel',192,23,75);
  cyl(lead,steel,-187,0,0,3.27,350,'x',32);
  thread(lead,-324,0,0,299,4);
  wheel(lead,2.1);
}

// Common dished, ribbed moulding on all three axes. The crank is eccentric,
// while the axis node remains concentric with the screw and its scale.
function wheel(axis,phase,cross=false,reverse=false) {
  const hub=group(axis,axis.name+' rim');
  if(cross) hub.rotation.y=-pi/2;
  turn(hub,black,0,0,0,[[-12.4,0],[-12.4,7.6],[-12,7.9],[-4.7,7.9],[-3,9.6],
    [.2,16.5],[4.8,16.5],[5.2,16.1],[5.2,14.4],[4.8,14], [.65,14],
    [-1.6,6.5],[3.45,6.5],[3.75,6.2],[3.75,0]]);
  knurl(hub,black,2.5,0,0,16.42,4.35,104,'x',.49,15.7);
  for(let i=0;i<4;i++){
    const a=phase+i*pi/2;
    box(hub,black,1.5,10*Math.cos(a),10*Math.sin(a),4,8,1.14,.17,a);
  }
  cyl(hub,dark,3.7,0,0,5.6,.55,'x');
  cyl(hub,steel,5.7,0,0,4.64,3.65,'x',6);
  cyl(hub,silver,7.68,0,0,4.2,.34,'x',6);
  cyl(hub,steel,7.89,0,0,2.35,.2,'x',32);
  const y=11.95*Math.cos(phase),z=11.95*Math.sin(phase);
  cyl(hub,black,2.56,y,z,3.33,5.58,'x');
  turn(hub,chrome,0,y,z,[[5.3,2.19],[6.5,2.19],[7,1.72],[23,1.95],[23.4,1.65],[23.4,0]],'x',32);
  cyl(hub,steel,23.48,y,z,.73,.18,'x');
  print(hub,axis.name+' graduations',dial(reverse),surface(100,1,(u,v)=>
    [-12.23+7.5*v,7.96*Math.cos(u*tau),-7.96*Math.sin(u*tau)]),.11,.48);
}

function tailstock(g) {
  const tail=group(g,'Tailstock',154,41,30);
  // C-section casting. Both front and rear flanges bear on the ways.
  slab(tail,paint,[[-30,.9],[-30,14],[-18,30],[-18,45],[-6,45],[-6,35],[6,14],[30,14],[30,.9]],'x',-22,22,.9);
  const top=path([[-14,33],[9,33],[15,39],[15,53],[9,59],[-14,59],[-18,55],[-18,37]]);
  hole(top,0,46,10.1);
  slab(tail,paint,top,'x',-30.5,30.5,.84);
  box(tail,paint,0,1.8,0,43,3.6,61,.6);
  box(tail,cast,0,-9,0,38,4.5,45,.36);
  cyl(tail,steel,0,1,23,3.2,23);
  cyl(tail,steel,0,15.35,23,6.18,1.07);
  cyl(tail,dark,0,15.94,23,5.4,.46);
  // The axis, collar and washer remain with the tailstock when loosened.
  const clamp=group(tail,'TailClamp',0,17.1,23);
  socket(clamp,0,5.1,0,4.99,6.21);
  cyl(clamp,steel,0,-4.6,0,2.98,7.3);
  cyl(tail,cast,-23.1,59.85,0,5.35,.38);
  socket(tail,-23.1,60.33,0,4.3,2.5);
  for(const x of [-13,14]){
    cyl(tail,steel,x,44,-18.92,3.3,.48,'z');
    cyl(tail,ink,x,44,-19.2,1.91,.17,'z',6);
  }
  const q=group(tail,'Quill',-46,46,0);
  q.userData.travel_mm=23;
  turn(q,chrome,0,0,0,[[-2.7,3.5],[-2.7,6.3],[-2.2,6.56],[6.95,6.56],[6.95,8.7],[7.6,9.34],
    [73.5,9.34],[73.5,3.5],[-2.7,3.5]]);
  thread(q,-2.3,0,0,8.13,7,'x',1,steel);
  ring(q,steel,7.39,0,0,9,.22);
  for(let i=0;i<24;i++) box(q,dark,10+i,9.31,0,.12,.12,i%5?1.7:3.4);
  turn(tail,steel,30.5,46,0,[[0,4],[0,9.2],[.9,9.2],[1.36,8.5],[1.36,4]]);
  box(tail,steel,29.67,59.88,0,1.6,.14,.39);
  const feed=group(tail,'TailWheel',44.2,46,0);
  cyl(feed,steel,-16,0,0,3.1,16,'x');
  wheel(feed,-.68,false,true);
}

function carriage(g) {
  const saddle=group(g,'Carriage',-22,41,30);
  saddle.userData.travel_mm=117;
  // Saddle, clamp lugs, split feed nut and machined dovetail with open screw channel.
  box(saddle,machined,0,4.46,0,69,8.92,69,.74);
  box(saddle,cast,0,-2.1,31,49,8,8,.47);
  box(saddle,brass,0,-13,45,43,17,12.4,.91);
  box(saddle,cast,0,-14.1,51.25,42.9,15.4,1.1,.29);
  for(const x of [-15,15]){
    cyl(saddle,steel,x,-14,51.9,2.54,.4,'z');
    cyl(saddle,ink,x,-14,52.14,1.23,.2,'z',6);
  }
  box(saddle,cast,0,-5,40,43,10,16,.78);
  for(const x of [-28,28]){
    cyl(saddle,dark,x,8.92,0,5.12,.21);
    socket(saddle,x,9.26,0,4.38,4);
    for(const z of [-27,27]) {
      box(saddle,cast,x,-6.4,z,12,3,16,.34);
      cyl(saddle,dark,x,-9.8,z,3.8,4,'y',6);
    }
  }
  box(saddle,machined,0,8.2,7,43,5.6,138,.26);
  for(const s of [-1,1]){
    const dovetail=[[6.1,10.9],[13,10.9],[17,18.7],[6.1,18.7]].map(([x,y])=>[s*x,y]);
    slab(saddle,steel,dovetail,'z',-62,76,.18);
    box(saddle,silver,s*11.45,18.89,7,10.69,.17,137.5);
  }
  box(saddle,cast,0,14.8,76,18,12,6,1.2);
  cyl(saddle,steel,0,15,77,8.88,6,'z',52);
  box(saddle,dark,0,23.86,77,.4,.15,5.92);
  const cross=group(saddle,'CrossWheel',0,15,92.7);
  thread(cross,0,0,-154,137,4,'z');
  cyl(cross,steel,0,0,-82,3.34,145,'z');
  wheel(cross,-1.22,true);

  const slide=group(saddle,'CrossSlide',0,15,0);
  slide.userData.travel_mm=52;
  const section=[[24,15.35],[-24,15.35],[-24,-3.4],[-14,-3.4],[-18,4.1],[18,4.1],[14,-3.4],[24,-3.4]];
  slab(slide,cast,section,'z',-17,48,.25);
  box(slide,silver,0,15.5,15.5,47.7,.21,64.6);
  // Small visible part of the tee slot. The post swivels about the captive nut.
  box(slide,dark,0,15.64,31,47.8,.13,6.64);
  cyl(slide,steel,8,15.75,31,3.37,.26);
  box(slide,ink,8,15.92,31,6.37,.16,.72,0,0,-.26);
  for (const z of [-11,13,39]) {
    cyl(slide,dark,25.6,2.9,z,3.81,3.78,'x',6);
    cyl(slide,steel,28,2.9,z,2.42,2.86,'x');
    cyl(slide,ink,29.49,2.9,z,1.12,.22,'x',6);
  }
  box(slide,brass,0,-1.3,42,11.2,11,10,.41);

  // EMCO tool block. The notch faces the chuck, with two separate tool
  // screws over the shank and a third screw through the swivel pivot.
  const post=group(slide,'Post',-7,0,31);
  const block=[[-14,15.93],[5,15.93],[5,42.2],[-14,42.2],[-14,33.3],[-2.33,33.3],
    [-2.33,19.15],[-14,19.15]];
  slab(post,dark,block,'z',-13.4,13.4,.36);
  for (const z of [-7.36,7.36]){
    cyl(post,steel,-6.65,37.58,z,2.59,12.88);
    thread(post,-6.65,31.12,z,2.45,3,'y',.92);
    socket(post,-6.65,49.54,z,4.49,5.55);
  }
  const bolt=group(post,'PostBolt',0,45,0);
  cyl(bolt,dark,0,-4.9,0,2.9,7.6);
  socket(bolt,0,3.72,0,4.78,5.94);
}

function chuckBody(g) {
  // Narrow knurled scroll ring behind a split, three-sector face.
  turn(g,steel,0,0,0,[[4,5.1],[4,13],[5,14.6],[9,14.6],[9,23.2],[22,23.2],
    [22,5.1],[4,5.1]]);
  turn(g,dark,0,0,0,[[10,13.2],[10,27.4],[10.52,28.6],[16.65,28.6],[17.3,27.65],
    [17.3,13.2],[10,13.2]]);
  knurl(g,dark,13.6,0,0,28.5,5.64,176,'x',.4,27);
  turn(g,silver,0,0,0,[[19.35,7],[19.35,25.4],[20,26],[26.5,26],[27,25.5],[27,7],[19.35,7]]);
  for(let i=0;i<3;i++){
    const angle=.18+tau*i/3;
    const sector=group(g,'Scroll sector '+i);
    sector.rotation.x=angle;
    const face=new T.Shape();
    const a=Math.asin(4/25.4);
    face.absarc(0,0,25.4,pi/2-a,pi/2-tau/3+a,true);
    face.absarc(0,0,7,pi/2-tau/3+Math.asin(4/7),pi/2-Math.asin(4/7),false);
    face.closePath();
    slab(sector,steel,face,'x',26.75,31,.22);
    box(sector,ink,27.1,15.8,0,.35,19.85,8.1);
    label(sector,dark,String(i+1),31.05,18.75,-7.5,1.86,3.12,0,pi/2);
    for(const [x,r] of [[13.64,28.84],[23.26,26.04]]){
      const pin=group(sector,'Tommy bar socket '+i+' '+x,x);
      pin.rotation.x=.88;
      cyl(pin,steel,0,r-.1,0,2.55,.55);
      cyl(pin,ink,0,r+.22,0,2.2,.2);
      ring(pin,steel,0,r+.24,0,2.28,.14,'y',24);
    }
    const jaw=group(g,'Jaw'+i,0,10*Math.cos(angle),10*Math.sin(angle));
    jaw.rotation.x=angle;
    // 11.7 mm of effective grip beyond the face matches the stock datum.
    slab(jaw,dark,[[27.34,.14],[42.47,.14],[42.47,4.1],[38.45,4.1],[38.45,8.55],
      [34.64,8.55],[34.64,13.6],[27.34,13.6]],'z',-3.73,3.73,.21);
    for(let j=0;j<3;j++){
      const x=42.71-j*3.92;
      box(jaw,steel,x,2.15+j*4.33,0,.15,3.95,7.01,.05);
    }
    for(let j=0;j<7;j++) box(jaw,steel,31.6+j*1.67,.1,0,.82,.2,4.7);
  }
}

const chuck=group(base,'Chuck',-112,87,30);
bed(base);
headstock(base,chuck);
chuckBody(chuck);
tailstock(base);
carriage(base);
await saveLathe(base);
