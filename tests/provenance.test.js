import assert from 'node:assert/strict';
import test from 'node:test';
import { contribution } from '../tools/validation/provenance.js';
import { machines, rigs } from '../tools/build/catalogue.js';

test('a level describes actual interaction support and unlabelled models still work', () => {
  assert.deepEqual(contribution('model', undefined, false), {level:'modelled'});
  assert.equal(contribution('moving', 'articulated', true).level, 'articulated');
  assert.throws(() => contribution('missing', 'simulated', false), /controls/);
  assert.throws(() => contribution('hidden', 'modelled', true), /controls/);
  assert.throws(() => contribution('invalid', 'bonus', false), /level/);
  for (const entry of machines) assert.equal(entry.level !== 'modelled', rigs.includes(entry.id));
});

test('credits keep raw source notes out of the browser catalogue', () => {
  const source = {title:'Original drawing', basis:'Measured'};
  const credits = {authors:['Sam'], geometry:'generated', licence:'Original drawing', sources:[source]};
  const read = () => contribution('press', 'simulated', true, credits);
  assert.deepEqual(read(), {level:'simulated', authors:['Sam']});
  source.url = 'javascript:void(0)';
  assert.throws(read, /web reference/);
  source.url = 'https://example.com';
  source.sha256 = 'unknown';
  assert.throws(read, /checksum/);
  credits.authors = [];
  assert.throws(read, /authors/);
});
