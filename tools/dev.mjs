import { watch } from 'node:fs';
import { serve } from './server.mjs';
import { run } from './run.mjs';

const build = () => run(process.execPath, ['tools/build/build.mjs']);
await build();
const server = await serve({ port: Number(process.env.PORT || 8000), live: true });
console.log('Watching the workshop at ' + server.origin);

// Coalesce saves and serialize full builds. A change during a build queues one more.
let busy = false, pending = false, timer;
async function rebuild() {
  if (busy) { pending = true; return; }
  busy = true;
  do {
    pending = false;
    try {
      await build();
      if (!pending) server.reload();
    } catch {
      console.error('Build failed. Save a correction to try again.');
    }
  } while (pending);
  busy = false;
}

for (const dir of ['engine', 'machines', 'website', 'tools']) {
  watch(dir, { recursive: true }, (_, file) => {
    if (file && /(^|[\\/])(node_modules|\.)/.test(file)) return;
    clearTimeout(timer);
    timer = setTimeout(rebuild, 150);
  });
}
