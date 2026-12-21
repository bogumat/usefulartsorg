import * as T from 'three';
import { box, cyl, finish, group, pi, ring, wire } from '../../../tools/model-kit/model-kit.mjs';
import { path, slab, hole, surface, turn, screw, knurl, paint, black, steel,
  chrome, ink, silver, dark, brass } from './hardware.mjs';
import { speedPlate, motorPlate, feedPlate, emco } from './plates.mjs';
import { print } from './export.mjs';

const cover=finish('Graphite ABS',0x201f23,.19,.45);
const motorEnamel=finish('Motor shell',0xc9c8bf,.18,.42);
const ivory=finish('Switch',0xe6d8b6,.1,.4);

function driveCover(base) {
  // The diagonal bottom passes below the idler and clears the fine feed.
  // Rounded ends are centred on the motor and idler respectively.
  const outline = new T.Shape();
  outline.moveTo(71,65).lineTo(71,108).lineTo(49,122).lineTo(-52,122)
    .bezierCurveTo(-81,122,-101,95,-87,68)
    .lineTo(-64,27).bezierCurveTo(-55,10,-38,5,-20,14).closePath();
  hole(outline,30,87,18.9);
  slab(base,cover,outline,'x',-210.6,-171.5,.85);
  const frame=new T.Shape();
  frame.moveTo(71,65).lineTo(71,108).lineTo(49,122).lineTo(-52,122)
    .bezierCurveTo(-81,122,-101,95,-87,68)
    .lineTo(-64,27).bezierCurveTo(-55,10,-38,5,-20,14).closePath();
  frame.holes.push(new T.Path().moveTo(63,70).lineTo(63,103).lineTo(46,114).lineTo(-51,114)
    .bezierCurveTo(-74,114,-90,93,-80,72).lineTo(-57,31)
    .bezierCurveTo(-50,17,-36,14,-23,21).closePath());
  slab(base,cover,frame,'x',-211.7,-210.4,.49);
  slab(base,dark,outline,'x',-171.45,-170,.25);
  // Relief lettering is in the mould, not a bright decal.
  for(const [u,v,w,h] of emco) box(base,cover,-211,101-(v+h/2)*.88,-62+(u+w/2)*.88,
    1.12,h*.88,w*.88,.17);
  // Front spring tongue and its two saw cuts.
  box(base,cover,-176.8,87,71.73,17.1,19,.82,.23);
  for (const y of [77.2,96.8]) box(base,ink,-178.1,y,71.88,14.6,.68,.28,.09);
  // Plate and spindle on the motor side.
  for(const [y,z] of [[49,-8],[70,-85],[117,-58]]) screw(base,-171,y,z,2.8);
}

function motor(base) {
  const g=group(base,'GeTeG',-170,87,-52);
  const end=new T.Shape();
  end.moveTo(-34,0).lineTo(-34,34).lineTo(34,34).lineTo(34,0)
    .bezierCurveTo(34,-46,-34,-46,-34,0);
  slab(g,motorEnamel,end,'x',0,28,1.35);
  turn(g,motorEnamel,0,0,0,[[27,32.5],[28.5,34.6],[76,34.6],[76.4,34.1],
    [77,34.5],[96,34.5],[111,30],[116,28.7],[118,27],[119,25],[119,0]]);
  for(const x of [28.5,76.4]) ring(g,steel,x,0,0,34.36,.22);
  cyl(g,steel,119,0,0,3.4,.3,'x');
  cyl(g,ink,119.2,0,0,2.7,.23,'x');
  for(const y of [-14,14]) {
    cyl(g,steel,119.1,y,0,1.3,.2,'x');
    cyl(g,dark,119.23,y,0,.82,.1,'x',6);
  }
  const brush=finish('Brush cap',0xd7c59c,.16,.52);
  for (const s of [-1,1]) {
    box(g,motorEnamel,94.3,0,s*30.7,18.8,18,7.8,2.9);
    cyl(g,steel,94.4,0,s*34.45,8,.5,'z',48);
    cyl(g,brush,94.4,0,s*34.8,7.56,.7,'z',48);
    box(g,paint,94.4,0,s*35.18,8,.7,.17,.07,0,0,-.52);
  }
  print(g,'GeTeG motor plate',motorPlate,surface(1,40,(u,v)=>{
    const a=1.05-v*.671;
    return [29.35+46*u,34.69*Math.sin(a),34.69*Math.cos(a)];
  }),.04,.68);
  // Fixed moulded legend and an independent two-way concave rocker.
  box(g,steel,14,34.9,0,25,.7,41,.28);
  box(g,motorEnamel,14,35.26,0,24,.68,40,.28);
  box(g,ivory,18.45,36.05,0,14.6,2.6,37,1);
  box(g,ink,18.45,37.26,0,11.34,.6,29.46,.28);
  box(g,motorEnamel,9.2,36.9,0,2.1,3.1,37,.95);
  for(const z of [-12,10.6,13.7]) box(g,silver,5,35.9,z,5.15,.8,.91,.28);
  for(const z of [-2.65,2.65]) box(g,silver,5,35.9,z,5.15,.8,.8,.21);
  for(const x of [2.7,7.3]) box(g,silver,x,35.9,0,.8,.8,5.5,.21);
  const rocker=group(g,'Rocker',18.45,37.6,0);
  slab(rocker,ivory,[[-13.65,-3],[-13.65,5.1],[-12,5.5],[-3,2.35],[3,2.35],
    [12,5.5],[13.65,5.1],[13.65,-3]],'x',-5.12,5.12,.52);

  // Motor support, cord restraint and flexible lead routed along the rear.
  box(g,paint,39,-34.8,0,46,9,19,1.7);
  box(g,paint,39,-36,33,46,9,64,1.4);
  box(g,paint,39,-39,57,46,15,16,1.1);
  cyl(g,dark,21,-24,-28,5.9,14,'z');
  wire(g,black,[[21,-24,-30],[23,-31,-42],[36,-63,-54],[59,-81,-58],
    [86,-83,-54],[100,-83,-43],[94,-83,-29],[68,-82,-25],[58,-80,-22],[55,-83.6,-22]],3.05,64);
  cyl(g,black,55,-85.81,-22,6.7,2.38);
  ring(g,dark,55,-84.58,-22,4.9,1.12,'y');
}

function fineFeed(g) {
  // Optional longitudinal drive as fitted to the reference machine.
  const panel=path([[2,24],[9,27],[58,54],[83,39],[83,3],[37,3]]);
  slab(g,paint,panel,'x',-197,-171,.92);
  slab(g,steel,panel,'x',-197.7,-197);
  // Project the screen print onto the polygon, trimming all four corners.
  const geo=new T.ShapeGeometry(panel);
  const uv=geo.attributes.uv;
  for(let i=0;i<uv.count;i++) uv.setXY(i,(uv.getX(i)-2)/81,(55-uv.getY(i))/52);
  print(g,'Longitudinal feed plate',feedPlate,geo.rotateY(-pi/2).translate(-197.78,0,0),.15);
  for (const [y,z] of [[8,42],[8,78],[38,77],[24,10]]) screw(g,-198.1,y,z,1.85,.8);
  cyl(g,dark,-201.6,15.6,65,6.55,8,'x');
  knurl(g,dark,-209.5,15.6,65,9,8,64);
  cyl(g,steel,-213.7,15.6,65,8.85,.6,'x');
  cyl(g,dark,-214.1,15.6,65,8.25,.52,'x');
  cyl(g,dark,-201,33.5,37,4.7,7,'x');
  cyl(g,ink,-204.6,33.5,37,2.85,.3,'x',6);
  cyl(g,dark,-183,32,84,4.8,.63,'z');
  cyl(g,steel,-183,32,84.4,4.35,.4,'z');
  cyl(g,ink,-183,32,84.65,2.5,.19,'z',6);
  cyl(g,paint,-161.3,23,75,8.1,19.5,'x');
}

export function headstock(g,chuck) {
  const profile = path([[-.2,41.85],[60.2,41.85],[60.2,107.6],[-.2,107.6]]);
  hole(profile,30,87,12.5);
  slab(g,paint,profile,'x',-170,-114,.85);
  turn(g,steel,-114,87,30,[[-2,6.2],[-2,13.9],[1,13.9],[1.6,12.8],[1.6,6.2],[-2,6.2]]);
  ring(g,ink,-112.4,87,30,11.2,.6);
  box(g,silver,-142,84.9,61.26,52.84,42.1,.54,.22);
  print(g,'EMCO data plate',speedPlate,surface(1,1,(u,v)=>[-168.35+52.7*u,105.85-41.9*v,61.57]),.3);
  for(const x of [-165.6,-118.6]) {
    cyl(g,steel,x,87,61.68,1.19,.36,'z');
    cyl(g,brass,x,87,61.93,.86,.25,'z',20,.99);
  }
  driveCover(g);
  motor(g);
  fineFeed(g);
  // The back pulley is visible through the aperture. Its hub, hollow
  // spindle and chuck are one rotating assembly.
  turn(chuck,dark,0,0,0,[[-96,7.6],[-96,10],[-93,11],[-92,15],[-94,18],[-95,19.7],
    [-89,22],[-80,22],[-80,7.6],[-96,7.6]]);
  turn(chuck,chrome,0,0,0,[[-97,5.1],[-97.5,5.6],[-97.5,7.1],[-97,7.55],
    [-.5,7.55],[0,9.35],[8,9.35],[8,5.1],[-97,5.1]]);
}
