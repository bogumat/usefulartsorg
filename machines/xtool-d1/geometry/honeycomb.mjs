import * as T from 'three';
import { finish, group, put, box, label, pi } from '../../../tools/model-kit/model-kit.mjs';
import { sides, dark, rubber, silver, white, bolt, wordmark } from './hardware.mjs';
import { panel } from '../simulation/routes.js';

// The 11 mm hold-down post gives an estimate of the clear span. Each
// neighbouring pair of cells shares one web. Leave the openings clear all
// the way down to the aluminium sheet, including for the alignment light.
export function honeycomb(root) {
  const {side,top,z}=panel;
  const bed=group(root,'Honeycomb',0,0,z);
  const foil=finish('Honeycomb walls',0x737a83,.48,.59);
  const cut=finish('Sheared foil',0xcbcfd2,.62,.38);
  foil.side=cut.side=T.DoubleSide;
  foil.vertexColors=true;
  const walls=[],edges=[],shading=[];
  const pitch=11.36, r=pitch/Math.sqrt(3), thickness=.36;
  for(let row=-24;row<=24;row++) for(let col=-21;col<=20;col++) {
    const x=(col+(row%2)*.5)*pitch, depth=1.5*row*r;
    for(let n=0;n<3;n++) {
      const a=pi*n/3, b=a+pi/3;
      const x1=x+r*Math.sin(a),z1=depth+r*Math.cos(a);
      const x2=x+r*Math.sin(b),z2=depth+r*Math.cos(b);
      const dx=(z2-z1)/r*thickness/2, dz=(x1-x2)/r*thickness/2;
      walls.push(x1,1,z1,x1,top,z1,x2,top,z2,x1,1,z1,x2,top,z2,x2,1,z2);
      // Recessed metal sees less light at the bottom of each cell.
      for(const v of [.018,.57,.57,.018,.57,.018]) shading.push(v,v,v);
      edges.push(x1-dx,top,z1-dz,x2-dx,top,z2-dz,x1+dx,top,z1+dz,
        x2-dx,top,z2-dz,x2+dx,top,z2+dz,x1+dx,top,z1+dz);
    }
  }
  for(const [triangles,mat] of [[walls,foil],[edges,cut]]) {
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(triangles,3));
    if(mat===foil) geo.setAttribute('color',new T.Float32BufferAttribute(shading,3));
    geo.computeVertexNormals();
    put(bed,mat,geo,0,-.04,0);
  }
  box(bed,silver,0,.4,0,side,.8,side);
  box(bed,dark,0,.91,0,side-4,.22,side-4);
  for(const x of [-171,-57,57,171]) box(bed,silver,x,10,0,.75,19,461);
  for(const s of sides) {
    box(bed,rubber,240*s,11.5,0,20,21,side,1.25);
    box(bed,rubber,0,11.5,240*s,460,21,20,1.25);
    box(bed,dark,230.4*s,21.5,0,.9,1,459);
    box(bed,dark,0,21.5,230.4*s,459,1,.9);
    for(const t of sides) {
      box(bed,silver,240*s,21.55,222*t,18.8,1.1,55, .45);
      box(bed,silver,212.5*s,21.55,240*t,36.3,1.1,18.8,.45);
      for(const [x,d] of [[240,240],[240,210],[210,240]]) bolt(bed,x*s,22.1,d*t,'y',1,1.8);
    }
  }
  wordmark(bed,0,22.08,-240,91,true);
  // The graduated edges meet at the front left. Millimetre minor marks,
  // longer 5 mm divisions and centimetre numerals on both axes.
  for(let i=0;i<=450;i++) {
    const l=i%5?2.6:i%10?4.6:7;
    const w=i%5?.23:.42;
    box(bed,silver,i-225,22.07,230.8+l/2,w,.12,l);
    box(bed,silver,-230.8-l/2,22.07,225-i,l,.12,w);
    if(i%10 || i<40 || i>410) continue;
    const value=String(i/10), width=value.length*2.75;
    label(bed,white,value,i-225,22.12,242,width,3.2,-pi/2);
    label(bed,white,value,-242,22.12,225-i,width,3.2,-pi/2);
  }
}
