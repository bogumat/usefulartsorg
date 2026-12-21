import { GLTFLoader, MeshoptDecoder } from '../../engine/rendering/three.js';
import { preparePreview, previewFit } from '../../website/gallery/preview.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .register(() => ({ name: 'geometry-only', loadTexture: async () => null }));

export async function checkModel(file, bytes, spec) {
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(8) !== bytes.length)
    throw Error(file + ': expected a binary glTF model');
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  for (const asset of [...json.buffers ?? [], ...json.images ?? []]) {
    if (asset.uri && !asset.uri.startsWith('data:')) throw Error(file + ': embed external assets');
  }
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const { scene } = await loader.parseAsync(data, '');
  if (spec) {
    for (const name of [spec.base, ...spec.axes.map(axis => axis.slide?.node)]) {
      if (name && !scene.getObjectByName(name)) throw Error(file + ': missing rig node ' + name);
    }
  }
  let triangles = 0;
  scene.traverse(m => {
    if (m.isMesh) triangles += (m.geometry.index ?? m.geometry.attributes.position).count / 3;
  });
  preparePreview(scene);
  const fit = previewFit(scene);
  if (!triangles || !Number.isFinite(fit.diameter) || !fit.diameter) throw Error(file + ': empty or invalid geometry');
  console.log(file, Math.round(bytes.length / 1024), 'KiB,', triangles, 'triangles');
  return fit;
}
