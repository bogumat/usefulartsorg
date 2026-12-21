// Export the same rig to both assets. Preserve the cabinet in its original
// quantised coordinates, including all the tools the simulator detaches.
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { copyToDocument, meshopt, unpartition, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { bake, finishes } from './finish.mjs';
import { batches, finish } from '../../../tools/model-kit/model-kit.mjs';

const directory = 'machines/unimat-3/assets/';
const cabinetPath = directory+'cabinet.glb';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder});

export function print(parent, name, image, geometry, metal=.28, rough=.4) {
  const mat = finish(name,0xffffff,metal,rough);
  mat.image = image;
  geometry.scale(.001,.001,.001);
  if(!batches.has(parent)) batches.set(parent,new Map());
  batches.get(parent).set(mat,[geometry]);
}

export async function saveLathe(root) {
  await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
  const cabinet = await io.read(cabinetPath);
  const stand = cabinet.getRoot().listNodes().find(n=>n.getName()==='Stand');
  const old = stand.listChildren().find(n=>n.getName()==='Unimat');
  stand.removeChild(old);
  await cabinet.transform(prune({keepSolidTextures:true,keepAttributes:true,keepIndices:true}));

  const doc = new Document();
  const materials = new Map();
  const texture = finishes(doc);
  const buffer = doc.createBuffer();
  function accessor(a) {
    return doc.createAccessor().setBuffer(buffer).setType(['','SCALAR','VEC2','VEC3','VEC4'][a.itemSize]).setArray(a.array);
  }
  function build(group) {
    const node = doc.createNode(group.name).setTranslation(group.position.toArray())
      .setRotation(group.quaternion.toArray()).setExtras(group.userData);
    for (const child of group.children) node.addChild(build(child));
    bake(group);
    for (const [mat,parts] of batches.get(group) ?? []) {
      if (!materials.has(mat)) {
        const m = doc.createMaterial(mat.name).setBaseColorFactor([...mat.color.toArray(),1])
          .setRoughnessFactor(mat.roughness).setMetallicFactor(mat.metalness);
        if(mat.image) m.setBaseColorTexture(doc.createTexture(mat.name).setMimeType('image/png').setImage(mat.image));
        materials.set(mat,m);
      }
      const geom = mergeVertices(parts.length===1 ? parts[0] : mergeGeometries(parts),1e-7);
      texture(materials.get(mat),mat,geom);
      const {position,normal,uv,color}=geom.attributes;
      const prim = doc.createPrimitive().setMaterial(materials.get(mat))
        .setAttribute('POSITION',accessor(position)).setAttribute('NORMAL',accessor(normal))
        .setIndices(accessor(geom.index));
      if(color) prim.setAttribute('COLOR_0',accessor(color));
      if(uv) prim.setAttribute('TEXCOORD_0',accessor(uv));
      const name = mat.image ? mat.name : group.name+' '+mat.name;
      node.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
    }
    return node;
  }
  const model = build(root);
  doc.createScene().addChild(model);
  await doc.transform(meshopt({encoder:MeshoptEncoder,quantizePosition:16,quantizeTexcoord:14}));
  const extras = {units:'metres',reference:'EMCO Unimat 3 parts list, pp. 2–8. Austrian machine, optional fine feed. Reconstructed exterior.'};
  doc.getRoot().getAsset().extras=extras;
  await io.write(directory+'model.glb',doc);
  stand.addChild(copyToDocument(cabinet,doc,[model]).get(model));
  cabinet.createExtension(EXTMeshoptCompression).setRequired(true);
  await cabinet.transform(unpartition());
  cabinet.getRoot().getAsset().extras={...extras,notes:'Cabinet and tooling positions are approximate.'};
  await io.write(cabinetPath,cabinet);
}
