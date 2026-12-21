// A bare inspection model remains backwards compatible. Explicit levels must
// match the package. Simulation accuracy still needs a human reviewer.
const levels = ['modelled', 'articulated', 'simulated'];
const text = value => typeof value === 'string' && !!value.trim();

export function contribution(id, level, rig, credits) {
  const selected = level ?? (rig ? 'articulated' : 'modelled');
  if (!levels.includes(selected)) throw Error(id + ': invalid contribution level');
  if (rig === (selected === 'modelled')) throw Error(id + ': level disagrees with presence of controls');
  if (!credits) return { level: selected };
  const { authors, licence, geometry, sources } = credits;
  if (!Array.isArray(authors) || !authors.length || !authors.every(text) || !text(licence)) {
    throw Error(id + ': include authors and licence in sources.json');
  }
  if (!['generated', 'binary', 'hybrid'].includes(geometry)) throw Error(id + ': unknown geometry source');
  if (!Array.isArray(sources) || !sources.length) throw Error(id + ': missing geometry references');
  for (const source of sources) {
    if (!text(source?.title) || !text(source.basis)) throw Error(id + ': describe the basis for each reference');
    if (source.url !== undefined && (!URL.canParse(source.url) ||
        !['http:', 'https:'].includes(new URL(source.url).protocol))) throw Error(id + ': expected a web reference');
    if (source.sha256 !== undefined && !/^[a-f0-9]{64}$/.test(source.sha256)) {
      throw Error(id + ': invalid source checksum');
    }
  }
  // Publish attribution only. Source records live beside the editable model.
  return { level: selected, authors };
}
