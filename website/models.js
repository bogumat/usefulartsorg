import { modelUrl } from '../engine/rendering/model-assets.js';

const music = import(document.querySelector('script[data-loop]').src)
  .catch(error => console.warn('Music unavailable', error));

export async function waitForMusic() {
  return (await music)?.prepared;
}

// Track filenames, never decoded scenes. A preview can still be finishing
// when the visitor opens a workshop, including one using the same model.
const loaded = new Set();
const pending = new Set();
export async function loadModel(loader, asset) {
  const request = loader.loadAsync(modelUrl(asset));
  pending.add(request);
  try {
    const model = await request;
    loaded.add(asset);
    return model;
  } finally {
    pending.delete(request);
  }
}

// Fill the HTTP cache without starting another GLTF loader or simulation.
export async function prefetchModels(assets, signal, physicsReady) {
  await Promise.allSettled([...pending, physicsReady]);
  for (const asset of assets) {
    if (loaded.has(asset)) continue;
    await waitForMusic();
    if (signal.aborted || document.hidden || navigator.connection?.saveData) return;
    try {
      const response = await fetch(modelUrl(asset), { priority: 'low', signal });
      // fetch resolves at the headers. Finish the body before starting another.
      await response.blob();
      if (response.ok) loaded.add(asset);
    } catch {
      // A later explicit visit will retry the normal way.
      if (signal.aborted) return;
    }
  }
}
