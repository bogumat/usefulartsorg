import { checkCapabilities } from '../../engine/simulation/capabilities.js';
import { rigs, modelPath } from './catalogue.js';

export const definitions = Object.create(null);
for (const id of rigs) {
  const { default: spec } = await import('../../machines/' + id + '/simulation/definition.js');
  if (!modelPath(spec.asset)) throw Error(id + ': unknown workshop model ' + spec.asset);
  checkCapabilities(spec);
  definitions[id] = spec;
}
