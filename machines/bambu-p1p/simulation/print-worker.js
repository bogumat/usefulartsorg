import { readPrint } from '../../../engine/processes/printing/print-file.js';
import { miniRocket, spiralVase } from './print-samples.js';

self.onmessage = async ({ data: { file, plate, sample } }) => {
  try {
    const preset = { vase:spiralVase, rocket:miniRocket }[sample];
    const source = preset ? await fetch(new URL('../machines/' + preset.archive, import.meta.url)) : file;
    if (preset && !source.ok) throw Error('Could not load ' + preset.name + '. Try again.');
    const plan = readPrint(new Uint8Array(await source.arrayBuffer()), preset?.name ?? file.name, plate);
    if (preset) plan.sample = sample;
    self.postMessage({ plan }, [plan.moves.buffer, ...plan.pieces.map(p => p.ends.buffer)]);
  } catch (error) {
    self.postMessage({ error: error.message || 'Cannot read this print file.' });
  }
};
