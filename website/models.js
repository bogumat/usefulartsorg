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
  const url = modelUrl(asset);
  const request = loader.loadAsync(url);
  pending.add(request);
  try {
    const model = await request;
    loaded.add(url);
    return model;
  } finally {
    pending.delete(request);
  }
}

// Fill the HTTP cache without evaluating the scripts or decoding the models.
export async function prefetchWorkshops(workshops, current, signal, physicsReady) {
  // Finish the models first. Inserting even a small script between models
  // can leave the next large download unfinished when the visitor switches.
  const queue = new Set(workshops.map(({ model }) => modelUrl(model)));
  for (const { id, scripts } of workshops) {
    // The active rig already imported its shared dependencies. A gallery
    // preview may have loaded another rig's model but none of its scripts.
    const target = id === current ? loaded : queue;
    for (const url of scripts) target.add(url);
  }
  await Promise.allSettled([...pending, physicsReady]);
  for (const url of queue) {
    if (loaded.has(url)) continue;
    await waitForMusic();
    if (signal.aborted || document.hidden || navigator.connection?.saveData) return;
    try {
      const response = await fetch(url, { priority: 'low', signal });
      // fetch resolves at the headers. Finish the body before starting another.
      await response.blob();
      if (response.ok) loaded.add(url);
    } catch {
      // A later explicit visit will retry the normal way.
      if (signal.aborted) return;
    }
  }
}
