// Retain the original CLI for the D1 file and pickup checks.
import { runSuite } from './suites.mjs';

await runSuite({ suite: 'files', id: 'xtool-d1' }, process.argv[2]);
