import { existsSync } from 'node:fs';
import { rigs } from '../build/catalogue.js';

// Discover the same operable machines as the site. Machine-specific checks
// are optional. All rigs get the common gallery and direct-load checks.
export const fixtures = new Map();
for (const id of rigs) {
  const path = new URL('../../machines/' + id + '/checks/browser.mjs', import.meta.url);
  const fixture = existsSync(path) ? await import(path) : {};
  for (const name of ['ready', 'gallery', 'restored', 'operation', 'files', 'firefox']) {
    if (name in fixture && typeof fixture[name] !== 'function') throw Error(id + ': invalid ' + name + ' check');
  }
  fixtures.set(id, fixture);
}

export function browserMatrix(checks) {
  return { include: [
    { suite: 'gallery' },
    ...[...checks].flatMap(([id, fixture]) => [
      { suite: 'operation', id },
      ...(fixture.files ? [{ suite: 'files', id }] : []),
    ]),
    { suite: 'firefox' },
  ] };
}

export const matrix = browserMatrix(fixtures);

export async function runSuite({ suite, id }, origin, screenshots) {
  if (!matrix.include.some(s => s.suite === suite && s.id === id)) {
    throw Error('Unknown browser suite ' + suite + ' ' + (id ?? ''));
  }
  // Keep the gallery and machine runners importable for local validation.
  if (suite === 'gallery') return (await import('./browser.mjs')).gallery(origin, screenshots);
  const { runChecks } = await import('./operations.mjs');
  return runChecks(suite, origin, id ? [id] : rigs);
}
