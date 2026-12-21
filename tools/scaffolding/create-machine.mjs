import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { validId } from '../validation/manifest.js';

const [, , id, name] = process.argv;
if (!id || !validId(id)) throw Error('Use a lower-case machine ID, e.g. npm run create-machine -- diy-vice');
const root = fileURLToPath(new URL('../../machines/', import.meta.url));
const dir = root + id;
await mkdir(dir); // Fail before copying anything if the name is already in use.
await cp(root + '_template', dir, { recursive: true, errorOnExist: true, force: false });
const file = dir + '/manifest.json';
const entry = JSON.parse(await readFile(file, 'utf8'));
entry.id = id;
entry.model = name?.trim() || id.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' ');
await writeFile(file, JSON.stringify(entry, null, 2) + '\n');
console.log('Created machines/' + id + '/. Run npm start and open http://127.0.0.1:8000/machine.html?id=' + id);
