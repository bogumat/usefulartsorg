import { GLTFLoader, MeshoptDecoder } from '../../engine/rendering/three.js';
import { preparePreview, previewFit } from '../../website/gallery/preview.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .register(() => ({ name: 'geometry-only', loadTexture: async () => null }));

// Check imported landmarks only. Some hardware, targets and camera anchors
// are built at bind time, so a walk of every "node" property is too broad.
function checkNodes(file, scene, spec) {
  if (!spec.base) throw Error(file + ': missing base node');
  const names = [
    spec.base, spec.toolMount, spec.toolRack?.node, spec.gauge?.node, spec.enclosure?.root,
    spec.fixture?.node, ...(spec.fixture?.jaws ?? []), ...(spec.hide ?? []),
    ...spec.axes.flatMap(axis => [axis.slide?.node, axis.wheel?.node]),
  ];
  for (const motor of spec.motors ?? []) names.push(motor.shaft?.node, motor.power?.node, motor.dial?.node);
  for (const slide of spec.slides ?? []) names.push(slide.travel?.node, slide.socket?.node, slide.bolt?.node);
  for (const panel of spec.enclosure?.panels ?? []) names.push(...panel.links.map(link => link.node));
  for (const name of names) {
    if (name !== undefined && !scene.getObjectByName(name)) throw Error(file + ': missing rig node ' + name);
  }
}

export async function checkModel(file, bytes, spec) {
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(8) !== bytes.length)
    throw Error(file + ': expected a binary glTF model');
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  for (const asset of [...json.buffers ?? [], ...json.images ?? []]) {
    if (asset.uri && !asset.uri.startsWith('data:')) throw Error(file + ': embed external assets');
  }
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const { scene } = await loader.parseAsync(data, '');
  if (spec) checkNodes(file, scene, spec);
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
