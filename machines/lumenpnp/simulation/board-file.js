import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { maxFileSize, parsePlacements } from './import.js';
import { parseArtwork } from './artwork.js';

const limit = 8 * 1024 * 1024;
const decoder = new TextDecoder();

export function checkFile(name, size) {
  const zip = /\.zip$/i.test(name);
  if (size > (zip ? limit : maxFileSize)) {
    throw Error(zip ? 'Choose a board ZIP up to 8 MiB.' : 'Choose a CSV up to 64 KiB.');
  }
  return zip;
}

// Keep only artwork and position files. Do not expand the KiCad project,
// unrelated attachments or nested archives included with a board.
function extract(bytes) {
  let total = 0;
  const names = new Set();
  function filter({ name, originalSize }) {
    if (/^(?:__MACOSX\/)|(?:^|\/)\./i.test(name) ||
        !/\.(csv|gtl|gto|gts|gm1|gko|gbr|ger|drl|xln)$/i.test(name)) return false;
    if (names.has(name)) throw Error('Duplicate board file in the ZIP.');
    names.add(name);
    total += originalSize;
    if (names.size > 48 || total > limit) throw Error('Use at most 48 board files and 8 MiB of expanded artwork.');
    if (/\.csv$/i.test(name)) checkFile(name, originalSize);
    return true;
  }
  try { return unzipSync(bytes, { filter }); }
  catch (e) {
    if (e.code != null || e instanceof RangeError) throw Error('Cannot open this ZIP. Export an unencrypted ZIP archive.');
    throw e;
  }
}

export function readBoardFile(bytes, name) {
  if (!checkFile(name, bytes.length)) return { name, rows: parsePlacements(decoder.decode(bytes)) };
  const files = extract(bytes);
  // A BOM is also a CSV. Identify placements by their columns, not the
  // filename, and never silently combine two placement exports.
  const csv = Object.keys(files).filter(path => /\.csv$/i.test(path));
  const positions = csv.filter(path => {
    const header = decoder.decode(files[path]).split(/[\r\n]/, 1)[0];
    return /\bposx\b/i.test(header) && /\bposy\b/i.test(header);
  });
  if (positions.length !== 1) throw Error('Include one top-side KiCad placement CSV with PosX and PosY in the ZIP.');
  const rows = parsePlacements(decoder.decode(files[positions[0]]));
  return { name, rows, artwork: parseArtwork(files, rows) };
}
