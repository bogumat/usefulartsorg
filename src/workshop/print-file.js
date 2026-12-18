import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { parsePrint } from './print-gcode.js';

const decoder = new TextDecoder();
const maxPlate = 256 * 1024 ** 2;
const tooLarge = 'This plate is too large for the simulator (256 MiB uncompressed).';

// Use the archive directory to list plates. Never inflate models, previews,
// unselected plates or arbitrary attachments from a project.
export function readPrint(bytes, name, selected) {
  if (bytes[0] !== 80 || bytes[1] !== 75) {
    if (bytes.length > maxPlate) throw Error(tooLarge);
    return parsePrint(decoder.decode(bytes), name);
  }
  const plates = [];
  const unpack = filter => {
    try { return unzipSync(bytes, { filter }); }
    catch { throw Error('Cannot open this 3MF. Export a sliced plate from Bambu Studio.'); }
  };
  unpack(entry => {
    if (/\.gcode$/i.test(entry.name) && !entry.name.startsWith('__MACOSX/')) plates.push(entry);
    return false;
  });
  if (!plates.length) throw Error('No G-code in this 3MF. Slice the plate in Bambu Studio first.');
  plates.sort((a,b) => a.name.localeCompare(b.name, 'en', { numeric:true }));
  const plate = plates.find(p => p.name === selected) ?? plates[0];
  if (plate.originalSize > maxPlate) throw Error(tooLarge);
  const entries = unpack(p => (p.name === plate.name && p.originalSize <= maxPlate) ||
    (/^Metadata\/(project_settings|slice_info)\.config$/i.test(p.name) && p.originalSize < 4*1024**2));
  const metadata = {};
  const number = plate.name.match(/plate_(\d+)/i)?.[1];
  for (const [key,data] of Object.entries(entries)) {
    if (/project_settings\.config$/i.test(key)) {
      try {
        const conf = JSON.parse(decoder.decode(data));
        for (const prop of ['filament_colour','filament_type','nozzle_diameter','layer_height'])
          metadata[prop] = conf?.[prop];
      } catch {} // Embedded G-code is independently printable.
    }
    if (/slice_info\.config$/i.test(key)) {
      const xml = decoder.decode(data);
      const section = xml.split(/<plate\b/i).find(s =>
        new RegExp('key="index"\\s+value="' + number + '"').test(s)) ?? xml;
      for (const [tag] of section.matchAll(/<filament\s+[^>]+>/gi)) {
        const attr = k => tag.match(new RegExp('\\b'+k+'="([^"]+)"','i'))?.[1];
        const i = +attr('id') - 1;
        if (i >= 0 && i < 254) {
          (metadata.colours ??= [])[i] = attr('color') ?? attr('colour');
          (metadata.types ??= [])[i] = attr('type');
        }
      }
    }
  }
  const title = name + (plates.length > 1 ? ' · ' + plate.name.split('/').pop() : '');
  const plan = parsePrint(decoder.decode(entries[plate.name]), title, metadata);
  plan.plates = plates.map(p => p.name);
  plan.plate = plate.name;
  return plan;
}
