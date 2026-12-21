import test from 'node:test';
import assert from 'node:assert/strict';
import { actionHint, controlFor, ControlTargets, interactionFor, pausedInspection } from './interactions.js';

test('paused controls allow only read-only camera or part inspection', () => {
  const object = {};
  for (const kind of ['axis', 'speed']) {
    assert.deepEqual(pausedInspection({ kind, object }), { view: 'Detail', focus: object });
  }
  const component = Object.freeze({});
  assert.equal(pausedInspection({ kind: 'part', component }).piece, component);
  for (const kind of ['power', 'panel', 'grip', 'button', 'unknown']) {
    assert.equal(pausedInspection({ kind }), undefined, kind);
  }
});

test('each machine owns its handlers, including controls bound after startup', () => {
  const machine = { spec: { interactions: { latch: {
    hint: ({ machine }) => ['Latch', machine.closed ? 'Open' : 'Close'],
    activate: ({ machine }) => { machine.closed = !machine.closed; },
  } } } };
  const targets = new ControlTargets(machine), object = {};
  const action = { kind: 'latch', object };
  targets.set(object, action);
  assert.equal(controlFor({ parent: object }, targets), action);
  assert.equal(pausedInspection(action), undefined);
  assert.deepEqual(actionHint(action), ['Latch', 'Close']);
  interactionFor(action).activate(action);
  assert.deepEqual(actionHint(action), ['Latch', 'Open']);
  assert.equal(interactionFor({ kind: 'latch', machine: { spec: {} } }).activate, undefined);
});

test('a simple button can supply a local hint and action without a registry', () => {
  let closed = false;
  const action = { kind: 'button', hint: () => ['Vice', closed ? 'Open' : 'Close'], activate: () => { closed = true; } };
  assert.deepEqual(actionHint(action), ['Vice', 'Close']);
  interactionFor(action).activate(action);
  assert.deepEqual(actionHint(action), ['Vice', 'Open']);
});

test('mechanical wheel drags preserve direction, pitch and Shift multiplier', () => {
  const moves = [], machine = { move: (...move) => moves.push(move) };
  const axis = { position: 10, increment: .02, spec: { id: 'X', pitch: 1, clockwise: -1, wheel: { axis: 'x' } } };
  const action = { kind: 'axis', component: axis, machine };
  const handler = interactionFor(action);
  const apply = handler.drag(action, { dialDrag: (direction, drag) => {
    assert.equal(direction, 'x');
    return drag;
  } });
  apply(Math.PI, 0, {});
  apply(null, 44, { shiftKey: true });
  handler.wheel(action, { deltaY: -1 });
  assert.deepEqual(moves, [['X', 9.5], ['X', 0], ['X', 10.02]]);
});
