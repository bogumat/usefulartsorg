import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { validId } from '../validation/manifest.js';

const levels = ['modelled', 'articulated', 'simulated'];
const defaults = id => id.split('-').map(word => word[0]?.toUpperCase() + word.slice(1)).join(' ');
const template = fileURLToPath(new URL('../../machines/_template/', import.meta.url));

export async function createMachine(root, id, name, level = 'modelled') {
  if (!validId(id)) throw Error('Use a lower-case machine ID, e.g. diy-vice');
  if (!levels.includes(level)) throw Error('Choose a level from ' + levels.join(', '));
  const dir = root + '/' + id;
  await mkdir(dir); // Reserve the name before copying. Never replace another contributor's files.
  await cp(template, dir, { recursive: true });
  const entry = JSON.parse(await readFile(dir + '/manifest.json', 'utf8'));
  entry.id = id;
  entry.model = name?.trim() || defaults(id);
  entry.level = level;
  if (level !== 'modelled') {
    const files = ['simulation/definition.js', 'ui/controls.jsx', 'tests/jaws.test.js', 'checks/browser.mjs'];
    for (const file of files) {
      const text = await readFile(new URL('./vice/' + file + '.tpl', import.meta.url), 'utf8');
      await mkdir(dir + '/' + file.split('/')[0], { recursive: true });
      await writeFile(dir + '/' + file, text.replaceAll('__ID__', id)
        .replaceAll('__SIMULATED__', String(level === 'simulated')));
    }
  }
  await writeFile(dir + '/manifest.json', JSON.stringify(entry, null, 2) + '\n');
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { level: { type: 'string' } } });
  let [id, name] = positionals;
  let { level } = values;
  if (!id && process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      id = (await rl.question('Machine ID (e.g. diy-vice) > ')).trim();
      if (!validId(id)) throw Error('Use a lower-case machine ID, e.g. diy-vice');
      name = await rl.question('Model name [' + defaults(id) + '] > ');
      level ??= (await rl.question('Level [modelled] / articulated / simulated > ')).trim().toLowerCase() || 'modelled';
    } finally { rl.close(); }
  }
  if (!id || positionals.length > 2) throw Error('Usage: npm run create-machine -- diy-vice "Workshop vice" [--level simulated]');
  await createMachine('machines', id, name, level);
  console.log('Created machines/' + id + '/. Run npm run dev and open http://127.0.0.1:8000/machine.html?id=' + id);
}
