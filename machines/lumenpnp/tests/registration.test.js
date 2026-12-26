import assert from 'node:assert/strict';
import test from 'node:test';
import { boards } from '../simulation/boards.js';
import { defaultRegistration, distance, measureRegistration, transform, validRegistration } from '../simulation/registration.js';

test('Two measured centres recover a board rotation and translation, and F3 independently checks the fit', () => {
  const fixture = boards.practice;
  const { board, fiducials } = fixture;
  const mount = { x: 1.2, y: -.8, angle: 1 };
  const readings = fiducials.map(p => transform(p, board, mount));
  const { correction, residual } = measureRegistration(fixture, readings);
  assert.ok(residual < 1e-9 && distance(correction, mount) < 1e-9);
  const placed = transform({ x: board.x + 10, y: board.y, angle: 90 }, board, correction);
  assert.ok(Math.abs(placed.x - (board.x + 1.2 + 10 * Math.cos(Math.PI / 180))) < 1e-9);
  assert.ok(Math.abs(placed.y - (board.y - .8 + 10 * Math.sin(Math.PI / 180))) < 1e-9);
  assert.ok(Math.abs(placed.angle - 91) < 1e-9);
  readings[2].y += .5;
  const check = measureRegistration(fixture, readings);
  assert.deepEqual(check.correction, correction);
  assert.ok(Math.abs(check.residual - .5) < 1e-9);
});

test('Saved registration allows measuring a board at the mounting limit and rejects impossible corrections', () => {
  const fixture = boards.pulse;
  const mount = { x: -2, y: 2, angle: -2 };
  const readings = fixture.fiducials.map(p => transform(p, fixture.board, mount));
  readings[0].x -= .05;
  readings[1].x -= .05;
  const { correction } = measureRegistration(fixture, readings);
  assert.ok(validRegistration(defaultRegistration()));
  assert.ok(validRegistration({ mount, correction }));
  assert.ok(!validRegistration({ mount, correction: { ...correction, angle: 0 } }));
  assert.ok(!validRegistration({ mount: { ...mount, x: 2.1 }, correction }));
  assert.ok(!validRegistration({ mount, correction: { ...correction, y: NaN } }));
});
