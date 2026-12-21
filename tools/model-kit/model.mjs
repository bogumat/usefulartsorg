// Stage the generator and all seed geometry in a disposable project layout.
// This also handles generators that read and rewrite their cabinet in place.
import { cp, copyFile, mkdir, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { validId } from '../validation/manifest.js';
import { checkModel } from '../validation/models.js';
import { run } from '../run.mjs';

const [, , id, step] = process.argv;
if (!validId(id)) throw Error('Usage: npm run model -- machine-id [path/to/frame.stp]');
const root = 'machines/' + id;
const configuration = root + '/geometry/build.json';
const options = existsSync(configuration) ? JSON.parse(await readFile(configuration, 'utf8')) : {};
if (options.step && !step) throw Error('Specify the frame STEP path as the second argument. See ' + root + '/README.md');
if (step && !options.step) throw Error(id + ' does not use a STEP input');
if (step && existsSync(root + '/sources.json')) {
  const { sources } = JSON.parse(await readFile(root + '/sources.json', 'utf8'));
  const expected = sources.find(ref => ref.input === 'step')?.sha256;
  if (expected && createHash('sha256').update(await readFile(step)).digest('hex') !== expected) {
    throw Error(id + ': STEP file differs from the recorded revision. Check the source before updating sources.json.');
  }
}
const definition = root + '/simulation/definition.js';
const spec = existsSync(definition) ? (await import('../../' + definition)).default : undefined;

async function generate(stage, dir) {
  const generator = 'geometry/model.mjs';
  const assets = dir + '/assets/';
  const seeds = options.preserve ?? [];
  if (!existsSync(root + '/' + generator)) {
    console.log('Using existing geometry. Only the poster will be regenerated.');
    await cp(root + '/assets', assets, { recursive: true });
    return;
  }
  for (const file of seeds) {
    if (!validId(file.slice(0, -4)) || !file.endsWith('.glb')) throw Error('Invalid model seed ' + file);
    await copyFile(root + '/assets/' + file, assets + file);
  }
  const deps = root + '/geometry/node_modules';
  if (existsSync(deps)) await symlink(resolve(deps), join(stage, deps), 'dir');
  else if (existsSync(root + '/geometry/package-lock.json')) {
    throw Error('Install the generator dependencies first. See ' + root + '/geometry/README.md');
  }
  const output = assets + 'model.glb';
  const raw = options.pack ? stage + '/raw.glb' : output;
  const args = [dir + '/' + generator, raw];
  if (step) {
    const parts = stage + '/parts.json';
    await run('python3', [dir + '/geometry/step.py', resolve(step), parts], stage);
    args.push(parts);
  }
  await run(process.execPath, args, stage);
  if (options.pack) {
    await run('npx', ['--yes', 'gltfpack@1.3.0', '-i', raw, '-o', output,
      '-kn', '-km', '-cc', '-ce', 'ext', '-vp', '16'], stage);
  }
}

const stage = await mkdtemp(join(tmpdir(), 'usefularts-model-'));
try {
  const dir = join(stage, root);
  for (const folder of ['engine', 'tools', 'website', 'node_modules']) {
    await symlink(resolve(folder), join(stage, folder), 'dir');
  }
  await copyFile('package.json', stage + '/package.json');
  await cp(root, dir, { recursive: true, filter: file => !['node_modules', 'assets'].includes(basename(file)) });
  const assets = dir + '/assets/';
  await mkdir(assets);
  await generate(stage, dir);
  const files = (await readdir(assets)).filter(file => file.endsWith('.glb'));
  if (!files.includes('model.glb')) throw Error(id + ': no assets/model.glb generated');
  for (const file of files) {
    const name = file === 'model.glb' ? id : id + '-' + file.slice(0, -4);
    await checkModel(name + '.glb', await readFile(assets + file), spec?.asset === name ? spec : undefined);
  }
  await run(process.execPath, ['tools/model-kit/poster.mjs', id], stage);
  // Copy back only after rendering succeeds. Leave manually supplied GLBs alone.
  if (!existsSync(root + '/geometry/model.mjs')) files.length = 0;
  await mkdir(root + '/assets', { recursive: true });
  for (const file of [...files, 'preview.webp']) await copyFile(assets + file, root + '/assets/' + file);
  console.log('Updated ' + root + '/assets');
} finally {
  await rm(stage, { recursive: true, force: true });
}
