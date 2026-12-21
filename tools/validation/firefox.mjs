import { runChecks } from './operations.mjs';

const [, , origin, ...ids] = process.argv;
await runChecks('firefox', origin, ids.length ? ids : undefined);
