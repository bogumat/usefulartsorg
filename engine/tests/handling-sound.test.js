import test from 'node:test';
import assert from 'node:assert/strict';
import { hardware, impacts } from '../audio/handling.js';
import { Machine } from '../mechanics/machine.js';
import { definitions } from '../../tools/build/definitions.js';

test('returning from CNC makes only the next manual turn sound', () => {
  const m = new Machine(definitions['sherline-5400']);
  const state = {}, hits = [];
  const update = () => hardware(m, { hit: name => hits.push(name) }, state);
  update();
  m.setCnc(true);
  m.axes.X.moveTo(1);
  update();
  m.setCnc(false);
  update();
  assert.deepEqual(hits, []);
  m.axes.X.moveTo(2);
  update();
  update();
  assert.deepEqual(hits, ['wheel']);
});

test('the first loose part after an empty bench can land on its last active frame', () => {
  const m = { parts: { items: [], active: false } };
  const state = {}, hits = [];
  const update = () => impacts(m, { hit: name => hits.push(name) }, state);
  update();
  const part = { velocity: [0, -800, 0] };
  m.parts.items.push(part);
  m.parts.active = true;
  update();
  part.velocity[1] = 0;
  m.parts.active = false;
  update();
  update();
  assert.deepEqual(hits, ['drop']);
});
