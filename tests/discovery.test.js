import test from 'node:test';
import assert from 'node:assert/strict';
import { rigs } from '../tools/build/catalogue.js';
import { browserMatrix, matrix } from '../tools/validation/suites.mjs';

test('every registered machine gets an independent operation check', () => {
  assert.deepEqual(matrix.include.filter(s => s.suite === 'operation').map(s => s.id), rigs);
  assert.ok(matrix.include.some(s => s.suite === 'firefox'));
  const {include} = browserMatrix(new Map([['new-vice', {}], ['second-mill', {files() {}}]]));
  assert.deepEqual(include.filter(s => s.id), [
    {suite:'operation', id:'new-vice'}, {suite:'operation', id:'second-mill'},
    {suite:'files', id:'second-mill'},
  ]);
});
