import test from 'node:test';
import assert from 'node:assert/strict';
import { pausedInspection } from './interactions.js';

test('paused controls allow only camera changes, even on interactive displays', () => {
  const object = {};
  for (const kind of ['axis', 'speed']) {
    assert.deepEqual(pausedInspection({ kind, object }), { view: 'Detail', focus: object });
  }
  assert.deepEqual(pausedInspection({ kind: 'cncScreen' }), { view: 'Controller' });
  assert.deepEqual(pausedInspection({ kind: 'lcd' }, 'Display'), { view: 'Fit' });
  assert.deepEqual(pausedInspection({ kind: 'travel', laser: {} }), { view: 'Head' });
  assert.deepEqual(pausedInspection({ kind: 'travel' }), { view: 'Print view' });
  for (const kind of ['power', 'laserControl', 'printerKey', 'plate', 'panel', 'probe', 'bit', 'unknown']) {
    assert.equal(pausedInspection({ kind }), undefined, kind);
  }
});

test('paused inspection preserves the selected sheet and accepts loose parts and purges', () => {
  const component = Object.freeze({});
  for (const kind of ['part', 'purge']) {
    assert.equal(pausedInspection({ kind, component }).piece, component);
  }
  const laser = Object.freeze({ sheet: component, onBed: { live: true } });
  assert.equal(pausedInspection({ kind: 'workpiece', component, laser }).piece, laser.onBed);
  assert.equal(pausedInspection({ kind: 'workpiece', component: {}, laser }), undefined);
});
