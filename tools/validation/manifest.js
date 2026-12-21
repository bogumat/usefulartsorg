export const validId = id => typeof id === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id);
export function validateEntry(id, entry) {
  if (!validId(id) || entry?.id !== id) throw Error(id + ': invalid or mismatched machine ID');
  for (const key of ['kind', 'model']) {
    if (typeof entry[key] !== 'string' || !entry[key].trim()) throw Error(id + ': missing ' + key);
  }
  for (const key of ['order', 'azimuth', 'elevation']) {
    if (key in entry && !Number.isFinite(entry[key])) throw Error(id + ': invalid ' + key);
  }
}
