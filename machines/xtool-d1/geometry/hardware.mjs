// The turned and folded parts common to the D1 chassis and module.
// Dimensions are in mm. 'axis' is the axis of the lathe or extrusion.
import * as T from 'three';
import { finish, group, put, box, cyl, pi, tau } from '../../../tools/model-kit/model-kit.mjs';

export const sides = [-1,1];
export const blue = finish('Slate anodised aluminium',0x647686,.72,.38);
export const lip = finish('Machined edge',0xa7b4c2,.78,.29);
export const dark = finish('Recess',0x27323c,.44,.49);
export const gold = finish('Champagne anodised aluminium',0xd7a65f,.69,.35);
export const edge = finish('Gold edge',0xffd99a,.7,.28);
export const red = finish('Carmine anodised aluminium',0xb51a22,.62,.4);
export const deep = finish('Carmine bevel',0x810d16,.59,.34);
export const steel = finish('Bearing steel',0xc8cdda,.87,.22);
export const silver = finish('Brushed aluminium',0xaeb6be,.72,.35);
export const screw = finish('Socket cap',0x42444a,.78,.31);
export const black = finish('Shadow',0x090a0d,.13,.58);
export const rubber = finish('Moulded black polymer',0x1b1c20,0,.59);
export const nylon = finish('Braided cable',0x24252a,.17,.57);
export const white = finish('Silkscreen',0xf3f3ef,.04,.51);
export const yellow = finish('Warning yellow',0xffce38);
export const hose = finish('Air assist',0x006ab7,.1,.35);

export function polygon(points) {
  return new T.Shape(points.map(p=>new T.Vector2(...p)));
}
export function rounded(x,y,w,h,r) {
  const a=x-w/2,b=x+w/2,c=y-h/2,d=y+h/2;
  const path=new T.Shape();
  path.moveTo(a+r,c);
  path.lineTo(b-r,c);path.quadraticCurveTo(b,c,b,c+r);
  path.lineTo(b,d-r);path.quadraticCurveTo(b,d,b-r,d);
  path.lineTo(a+r,d);path.quadraticCurveTo(a,d,a,d-r);
  path.lineTo(a,c+r);path.quadraticCurveTo(a,c,a+r,c);
  return path;
}
// On X sections the drawing coordinates are (-Z,Y), on Y they are (X,Z).
export function plate(g,mat,outline,x,y,z,depth,axis='z',bevel=0) {
  const geo=new T.ExtrudeGeometry(outline,{depth:depth-2*bevel,curveSegments:3,
    bevelEnabled:bevel>0,bevelSegments:1,bevelThickness:bevel,bevelSize:bevel});
  geo.translate(0,0,bevel-depth/2);
  put(g,mat,geo,x,y,z,axis==='y'?pi/2:0,axis==='x'?pi/2:0);
}
export function turned(g,mat,x,y,z,profile,axis='y',segments=24) {
  const geo=new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),segments);
  put(g,mat,geo,x,y,z,axis==='z'?pi/2:0,0,axis==='x'?-pi/2:0);
}
export function bolt(g,x,y,z,axis='y',sign=1,r=2.8,mat=screw) {
  const shifted=(offset)=>[x+(axis==='x'?offset*sign:0),
    y+(axis==='y'?offset*sign:0),z+(axis==='z'?offset*sign:0)];
  cyl(g,black,x,y,z,r+.32,.15,axis,16);
  cyl(g,mat,...shifted(.15),r,.24,axis,16);
  cyl(g,black,...shifted(.30),r*.47,.1,axis,6);
}
// The two lips straddle a round rail. Both faces have a pressed shield
// and a raised inner race, as on the replacement D-series wheels.
export function wheel(g,x,y,z,axis,sign) {
  turned(g,steel,x,y,z,[[5.8,-4],[7.1,-4],[7.5,-3.6],[7.5,-2.8],
    [6,-1.6],[5.6,-.85],[5.45,0],[5.6,.85],[6,1.6],[7.5,2.8],
    [7.5,3.6],[7.1,4],[5.8,4]],axis);
  cyl(g,screw,x,y,z,5.85,7.5,axis);
  cyl(g,silver,x,y,z,4,10,axis);
  bolt(g,x+(axis==='x'?5*sign:0),y,z+(axis==='z'?5*sign:0),axis,sign,2.5,steel);
}
export function stepper(g,x,y,z,axis,thickness) {
  // 42 mm square motor with clipped corners, laminated centre and end bells.
  const casing=polygon([[-21,-15],[-15,-21],[15,-21],[21,-15],[21,15],[15,21],[-15,21],[-21,15]]);
  const at=t=>[x+(axis==='x'?t:0),y+(axis==='y'?t:0),z];
  plate(g,rubber,casing,x,y,z,thickness-13,axis,.35);
  for(const s of sides) {
    plate(g,screw,casing,...at(s*(thickness/2-3.5)),7,axis,.45);
    for(const t of sides) {
      const [a,b,c]=at(-thickness/2);
      bolt(g,a+(axis==='y'?s*15.5:0),b+(axis==='x'?s*15.5:0),c+t*15.5,axis,-1,2.15);
    }
  }
  cyl(g,steel,...at(thickness/2+1),11,2,axis);
  cyl(g,silver,...at(thickness/2+6),2.5,10,axis);
  cyl(g,black,...at(-thickness/2),4.2,.35,axis);
  cyl(g,steel,...at(-thickness/2-.2),2.5,.25,axis);
}

// Traced from the proportions on the housing. A flat silhouette avoids
// extruding the printed graphics and avoids any external font or texture.
export function wordmark(g,x,y,z,width,top=false) {
  const xShape=polygon([[0,0],[3.7,3.6],[.3,7],[4.2,7],[5.8,5.35],[7.4,7],[11.1,7],
    [7.7,3.6],[11.45,0],[7.5,0],[5.7,1.95],[3.8,0]]);
  const t=polygon([[12,7],[22,7],[22,4.65],[18.35,4.65],[18.35,0],[15.6,0],[15.6,4.65],[12,4.65]]);
  const l=polygon([[48,7],[50.8,7],[50.8,2.4],[57,2.4],[57,0],[48,0]]);
  const os=[29,41].map(cx=>{
    const o=rounded(cx,3.5,10.9,7,3.4);
    o.holes.push(rounded(cx,3.5,5.95,2.75,1.35));
    return o;
  });
  const geo=new T.ShapeGeometry([xShape,t,...os,l],4);
  geo.center().scale(width/57,width/57,1);
  put(g,white,geo,x,y,z,top?-pi/2:0);
}

// 20 teeth at 2 mm pitch. Measure between pulley axes on the pitch line.
// Rotate the complete belt section to use it on the two side plates.
export function drive(g,x,y,z,loop,side=0) {
  const span=(loop-40)/2,r=40/tau;
  const axis=side?'x':'y';
  const pos=(u,v=0,w=0)=>side?[x+w,y+v,z+u]:[x+u,y+w,z+v];
  const belt=side?[6,1.15,span]:[span,6,1.15];
  const tooth=side?[5.9,.65,.94]:[.94,5.9,.65];
  for(const s of sides) {
    box(g,rubber,...pos(0,s*(r+.24)),...belt);
    // Flat strips with teeth on the inner runs.
    const name=(side?'Y':'X')+(s===1?'Belt':'Return');
    const run=g.getObjectByName(name) ?? group(g,name);
    for(let u=1-span/2;u<span/2;u+=2) box(run,black,...pos(u,s*(r-.65)),...tooth);
    const at=s*span/2;
    cyl(g,steel,...pos(at),r-.93,7,axis);
    for(let i=0;i<20;i++) {
      const a=tau*i/20;
      const p=pos(at+(r-.6)*Math.cos(a),(r-.6)*Math.sin(a));
      if(side) box(g,steel,...p,6.35,1,.62,0,-a);
      else box(g,steel,...p,.62,6.35,1,0,0,-a);
    }
    for(const f of sides) cyl(g,silver,...pos(at,0,f*4),r+1.6,1,axis);
    cyl(g,screw,...pos(at),4,11,axis);
    bolt(g,...pos(at,0,side?-side*5.5:5.5),axis,side?-side:1,2.4);
    const vertices=[];
    // Outer skin and both sidewalls of the half wrap.
    for(let i=0;i<16;i++) {
      const point=(n,w,rad=r+.815)=>{
        const a=pi*(n/16-.5);
        return pos(at+s*rad*Math.cos(a),rad*Math.sin(a),w);
      };
      vertices.push(...point(i,-3),...point(i,3),...point(i+1,3),
        ...point(i,-3),...point(i+1,3),...point(i+1,-3));
      for(const f of sides) {
        const w=3*f;
        vertices.push(...point(i,w),...point(i,w,r-.34),...point(i+1,w,r-.34),
          ...point(i,w),...point(i+1,w,r-.34),...point(i+1,w));
      }
    }
    const arc=new T.BufferGeometry();
    arc.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    arc.computeVertexNormals();
    put(g,beltWrap,arc,0,0,0);
  }
}
const beltWrap=rubber.clone();
beltWrap.side=T.DoubleSide;
