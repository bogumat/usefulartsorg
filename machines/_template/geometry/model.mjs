// Small inspection-only example. Model-kit dimensions are in mm.
import { box, cyl, finish, group, save } from '../../../tools/model-kit/model-kit.mjs';
import { fileURLToPath } from 'node:url';

const body = group(null, 'Vice');
const jaw = group(body, 'SlidingJaw', 0, 0, 56);
const handle = group(jaw, 'Handle', 0, 48, 39);
const paint = finish('Enamel', 0x285f70, .24, .38);
const steel = finish('Steel', 0xb7baba, .72, .33);
const dark = finish('Screw', 0x36383a, .55, .46);
cyl(body, paint, 0, 7, -16, 65, 14);
box(body, paint, 0, 29, -18, 76, 42, 96, 5);
box(body, paint, 0, 64, -27, 90, 56, 30, 4);
box(body, steel, 0, 84, -9, 94, 20, 7, 1);
box(jaw, steel, 0, 43, -43, 43, 22, 110, 2);
box(jaw, paint, 0, 61, 0, 90, 62, 30, 4);
box(jaw, steel, 0, 84, -18, 94, 20, 7, 1);
cyl(jaw, dark, 0, 48, 22, 10, 23, 'z');
cyl(handle, steel, 0, 0, 0, 15, 18, 'z');
cyl(handle, steel, 0, 9, 0, 4, 144, 'x');
for (const end of [-72, 72]) cyl(handle, dark, end, 9, 0, 8, 9, 'x');
handle.rotation.z = Math.PI / 7;
await save(body, fileURLToPath(new URL('../assets/model.glb', import.meta.url)));
