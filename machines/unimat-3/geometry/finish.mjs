// Small-scale lighting is baked only within a rigid assembly. Cast shadows
// between moving parts are evaluated by the viewer at the actual axis settings.
import { createCanvas } from '@napi-rs/canvas';
import { DoubleSide, Float32BufferAttribute, Ray, Vector3 } from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { MeshBVH } from 'three-mesh-bvh';
import { batches } from '../../../tools/model-kit/model-kit.mjs';

function grain(brushed) {
  const size=192;
  const canvas=createCanvas(size,size), c=canvas.getContext('2d');
  const n=c.createImageData(size,size), albedo=c.createImageData(size,size);
  let seed=3308;
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)-.5;
  for(let y=0;y<size;y++) {
    const line=noise();
    for(let x=0;x<size;x++) {
      const k=4*(x+y*size);
      const chip=noise(), u=noise(), v=noise();
      const light=brushed ? 229+line*31+chip*24 : 238+chip*29+u*8;
      albedo.data.set([light,light,light,255],k);
      n.data.set([128+u*(brushed?6:34),128+(brushed?line*23+v*12:v*34),254,255],k);
    }
  }
  c.putImageData(n,0,0);
  const normal=canvas.toBuffer('image/png');
  c.putImageData(albedo,0,0);
  return {normal,color:canvas.toBuffer('image/png')};
}

const textureFinish=new Map([
  ['Ivory enamel','Cast'],['Motor shell','Cast'],['Graphite ABS','Cast'],
  ['Machined alloy','Brushed'],['Ground steel','Brushed'],['Cast iron','Brushed'],
]);

export function finishes(doc) {
  const tiles=new Map();
  function texture(name,image) {
    return doc.createTexture(name).setMimeType('image/png').setImage(image);
  }
  return (m,mat,geo)=>{
    const key=textureFinish.get(mat.name);
    if(!key) return;
    if(!tiles.has(key)){
      const {color,normal}=grain(key==='Brushed');
      tiles.set(key,[texture(key+' grain',color),texture(key+' relief',normal)]);
    }
    const [albedo,bump]=tiles.get(key);
    m.setBaseColorTexture(albedo).setNormalTexture(bump).setNormalScale(key==='Cast' ? .48 : .56);
    // Project in local space to keep the grain attached to sliding parts.
    const p=geo.attributes.position, uv=[];
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      uv.push((x+.43*y)*26,(z+.87*y)*32);
    }
    geo.setAttribute('uv',new Float32BufferAttribute(uv,2));
  };
}

const directions=Array.from({length:52},(_,i)=>{
  const a=i*2.399963, y=(i+.5)/26-1, r=Math.sqrt(1-y*y);
  return new Vector3(r*Math.cos(a),y,r*Math.sin(a));
});
const split = new TessellateModifier(.008,4);

// Soft contact in casting recesses, bolt heads, rims and dovetails. Do not
// subdivide the fine threads or small turned hardware.
export function bake(group) {
  const materials=batches.get(group) ?? new Map();
  const parts=[];
  for(const [mat,list] of materials) {
    const geo=list.length===1?list[0]:mergeGeometries(list);
    if(!mat.image) parts.push(geo);
  }
  if(!parts.length) return;
  const tree=new MeshBVH(mergeGeometries(parts));
  const ray=new Ray(), n=new Vector3();
  for(const [mat,list] of materials) {
    if(mat.image) continue;
    let geo=mergeGeometries(list);
    if(geo.attributes.position.count>50000) continue;
    if(textureFinish.has(mat.name)) geo=split.modify(geo);
    geo=mergeVertices(geo,1e-7);
    const {position,normal}=geo.attributes;
    const colors=[];
    for(let i=0;i<position.count;i++){
      n.fromBufferAttribute(normal,i).normalize();
      ray.origin.fromBufferAttribute(position,i).addScaledVector(n,.00009);
      let blocked=0,total=0;
      for(const d of directions) {
        const weight=n.dot(d);
        if(weight<.02) continue;
        total+=weight;
        ray.direction.copy(d);
        const hit=tree.raycastFirst(ray,DoubleSide,.00002,.021);
        if(hit) blocked+=weight*(1-hit.distance/.021);
      }
      const value=1-.76*blocked/(total||1);
      colors.push(value,value,value);
    }
    geo.setAttribute('color',new Float32BufferAttribute(colors,3));
    materials.set(mat,[geo]);
  }
}
