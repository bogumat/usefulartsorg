// Keep the entry point separate from the registry imported by browser checks.
import { matrix, runSuite } from './suites.mjs';

const [, , suite, origin, id, screenshots] = process.argv;
if (suite === '--matrix') console.log(JSON.stringify(matrix));
else await runSuite({ suite, id: id || undefined }, origin, screenshots);
