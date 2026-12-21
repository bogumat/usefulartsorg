import * as T from 'three';
import { box, cyl, put, finish, pi, tau } from '../../../tools/model-kit/model-kit.mjs';

export const paint=finish('Ivory enamel',0xd1cdbd,.11,.43);
export const silver=finish('Ground steel',0xb3b1a9,.82,.32);
export const steel=finish('Steel',0x858580,.78,.36);
export const machined=finish('Machined alloy',0x939697,.69,.39);
export const cast=finish('Cast iron',0x656668,.63,.48);
export const dark=finish('Black oxide',0x373638,.69,.4);
export const black=finish('Black moulding',0x222125,.08,.38);
export const ink=finish('Recess',0x0f0f12,.18,.68);
export const chrome=finish('Polished steel',0xd1cec4,.89,.2);
export const brass=finish('Brass',0xb49358,.72,.36);

export function path(points) {
  return new T.Shape(points.map(p=>new T.Vector2(...p)));
}
export function hole(shape,u,v,r) {
  shape.holes.push(new T.Path().absarc(u,v,r,0,tau,true));
  return shape;
}

// In the end elevation +u points towards the operator, +v is up.
// Extruding a profile gives real openings, including the spindle bore.
export function slab(g,m,profile,axis,start,end,bevel=0) {
  const shape=Array.isArray(profile)?path(profile):profile;
  const depth=end-start-2*bevel;
  const geo=new T.ExtrudeGeometry(shape,{depth,bevelEnabled:!!bevel,
    bevelThickness:bevel,bevelSize:bevel,bevelSegments:2,curveSegments:32});
  if(axis==='x') geo.rotateY(-pi/2).translate(end-bevel,0,0);
  if(axis==='y') geo.rotateX(pi/2).translate(0,end-bevel,0);
  if(axis==='z') geo.translate(0,0,start+bevel);
  put(g,m,geo,0,0,0);
}

// Turning profiles [axial station, radius]. Split each edge for a crisp
// corner at a shoulder, keeping the normals smooth around the circumference.
export function turn(g,m,x,y,z,points,axis='x',segments=72) {
  for(let i=1;i<points.length;i++){
    const geo=new T.LatheGeometry(points.slice(i-1,i+1).map(([a,r])=>new T.Vector2(r,a)),segments);
    put(g,m,geo,x,y,z,axis==='z'?pi/2:0,0,axis==='x'?-pi/2:0);
  }
}

// Real helical crest, root and flank surfaces. No stack of floating rings.
export function thread(g,x,y,z,length,radius,axis='x',pitch=1,m=steel) {
  const steps=20, vertices=[], indices=[];
  const run = Math.ceil(length/pitch*steps);
  for(let i=0;i<=run;i++){
    const a=tau*i/steps;
    for(const [f,depth] of [[0,.52],[.12,.52],[.43,0],[.67,0],[1,.52]]){
      const r=radius-depth*pitch;
      vertices.push(r*Math.sin(a),(i/steps+f)*pitch,r*Math.cos(a));
    }
    if(!i) continue;
    for(let k=5*i;k<5*i+4;k++) indices.push(k-5,k,k+1,k-5,k+1,k-4);
  }
  const geo=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(vertices,3)).setIndex(indices);
  geo.computeVertexNormals();
  put(g,m,geo,x,y,z,axis==='z'?pi/2:0,0,axis==='x'?-pi/2:0);
}

export function knurl(g,m,x,y,z,r,width,n,axis='x',height=.27,bore=0) {
  const points=[];
  for(let i=0;i<n*2;i++){
    const a=pi*i/n, d=r+(i%2 ? 0 : height);
    points.push([d*Math.cos(a),d*Math.sin(a)]);
  }
  const outline=path(points);
  if(bore) hole(outline,0,0,bore);
  const geo=new T.ExtrudeGeometry(outline,{depth:width,bevelEnabled:false,curveSegments:32}).translate(0,0,-width/2);
  put(g,m,geo,x,y,z,0,axis==='x'?pi/2:0);
}

export function socket(g,x,y,z,r=4,height=4,m=dark) {
  // Top face at y. The six-sided recess is open down to the dark floor.
  const shape=new T.Shape().absarc(0,0,r-.2,0,tau);
  const hex=new T.Path().moveTo(.51*r,0);
  for(let i=1;i<6;i++) hex.lineTo(.51*r*Math.cos(tau*i/6),.51*r*Math.sin(tau*i/6));
  hex.closePath();
  shape.holes.push(hex);
  const geo=new T.ExtrudeGeometry(shape,{depth:height-.4,bevelSize:.19,bevelThickness:.2,bevelSegments:2,curveSegments:14});
  put(g,m,geo,x,y-.2,z,pi/2);
  cyl(g,ink,x,y-height*.7,z,.6*r,.2);
}

export function screw(g,x,y,z,r,rot=0) {
  cyl(g,dark,x,y,z,r,.48,'x');
  cyl(g,steel,x-.23,y,z,r*.83,.36,'x');
  box(g,ink,x-.43,y,z,.12,.52,1.52*r,0,rot);
}

// Parametric patch for printing on cylinders or a flat face. glTF UVs
// start at the upper left. Corner order determines the visible side.
export function surface(cols,rows,point) {
  const p=[],uv=[],index=[];
  for(let j=0;j<=rows;j++) for(let i=0;i<=cols;i++){
    const u=i/cols,v=j/rows,k=p.length/3;
    p.push(...point(u,v)); uv.push(u,v);
    if(i&&j) index.push(k-cols-2,k-1,k, k-cols-2,k,k-cols-1);
  }
  const geo=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(p,3))
    .setAttribute('uv',new T.Float32BufferAttribute(uv,2)).setIndex(index);
  geo.computeVertexNormals();
  return geo;
}
