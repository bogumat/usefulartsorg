import { checkDefinition } from '../validation/simulation.js';
import { rigs, modelPath } from './catalogue.js';

export const definitions = Object.create(null);
for (const id of rigs) {
  const { default: spec } = await import('../../machines/' + id + '/simulation/definition.js');
  checkDefinition(id, spec);
  if (!modelPath(spec.asset)) throw Error(id + ': unknown workshop model ' + spec.asset);
  definitions[id] = spec;
}

export async function checkInterfaces() {
  const { checkInterfaces: validate } = await import('../validation/interfaces.js');
  return validate(definitions);
}
