import test from 'node:test';
import assert from 'node:assert/strict';
import spec, { simulated } from '../simulation/definition.js';

test('__ID__ · the jaw stops at contact and restores its position', () => {
  const vice = new spec.Model(spec);
  vice.toggle();
  vice.advance(.25);
  assert.equal(vice.gap, 38);
  vice.advance(10);
  assert.equal(vice.gap, simulated ? 24 : 0);
  assert.equal(vice.clamped, simulated);
  assert.equal(vice.busy, false);
  const saved = vice.snapshot();
  vice.reset();
  assert.equal(vice.gap, 40);
  vice.restore(saved);
  assert.equal(vice.gap, saved.gap);
  assert.equal(vice.clamped, simulated);
  vice.reset();
  vice.swapBlank();
  vice.move(-1);
  assert.equal(vice.gap, 0);
});
