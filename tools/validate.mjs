import { run } from './run.mjs';
import { serve } from './server.mjs';

for (const step of ['test', 'typecheck', 'build']) await run('npm', ['run', step]);

await run('python3', ['-B', '-m', 'unittest', 'discover', '-s', 'tests', '-p', 'preview_test.py']);

const { matrix, runSuite } = await import('./validation/suites.mjs');
const server = await serve();
try {
  for (const suite of matrix.include) await runSuite(suite, server.origin);
} finally {
  server.close();
}
