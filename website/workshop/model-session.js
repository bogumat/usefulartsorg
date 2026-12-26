import { readSnapshot, saveSnapshot } from './session-store.js';

// Custom rigs own their session format. Keep their path independent of the
// shared cutting simulation and its sampled stock fields.
export function saveSession(id, model, snapshot = m => m.snapshot()) {
  try {
    return saveSnapshot(id, snapshot(model));
  } catch {
    return 'Unable to save this work. Keep this tab open and retry.';
  }
}

export function restoreSession(id, spec, data) {
  const model = new spec.Model(spec);
  try {
    model.restore(data === undefined ? readSnapshot(id) : data);
    return model;
  } catch {
    return new spec.Model(spec);
  }
}
