import assert from 'node:assert/strict';
import test from 'node:test';
import spec from '../simulation/definition.js';
import { parseVector } from '../../../engine/processes/laser/vectors.js';
import { unpackJob } from '../simulation/session.js';

test('D1 · 49 pieces share one cut history and survive a tab reload', async t => {
  const make = () => {
    const laser = new spec.Model(spec);
    t.after(async () => { await laser.parts.ready; laser.parts.world?.free(); });
    return laser;
  };
  const laser = make();
  const circles = Array.from({length:49}, (_,i) =>
    '<circle cx="'+(11+13*(i%7))+'" cy="'+(11+13*Math.floor(i/7))+'" r="4"/>').join('');
  const svg = '<svg width="100mm" height="100mm" viewBox="0 0 100 100">'+circles+'</svg>';
  laser.addDesign({name:'grid.svg', ...parseVector(svg,'grid.svg')});
  laser.setMode('Cut');
  laser.toggle();
  laser.advance(laser.program.duration + 1);
  const json = JSON.stringify(laser.snapshot());
  assert.ok(json.length < 600000, 'one job must fit comfortably in tab storage');
  const packed = JSON.parse(json);
  assert.equal(packed.records.length,1);
  const copy = make();
  copy.restore(packed);
  assert.equal(copy.parts.items.length,49);
  assert.equal(copy.parts.items[48].stock.laser.history[0], copy.sheet.history[0]);
  const legacy = unpackJob(packed);
  delete legacy.records;
  delete legacy.version;
  const migrated = make();
  migrated.restore(legacy);
  assert.equal(migrated.parts.items.length,49);
  assert.throws(() => unpackJob({...packed, records: []}), /Missing laser pass/);
});
