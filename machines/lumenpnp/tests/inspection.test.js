import assert from 'node:assert/strict';
import test from 'node:test';
import spec from '../simulation/definition.js';
import {
  beginInspection, endInspection, inspectSite, observedSite, practiceDefects, rework, scanBoard,
} from '../simulation/inspection.js';

function finishScan(model) {
  scanBoard(model);
  for (let i = 0; model.busy && i < 500; i++) model.advance(.35);
  assert.ok(!model.busy);
  assert.ok(model.inspection.results.every(Boolean));
}

test('Inspection follows the mounted board, rechecks all four defects and leaves stock and history intact', () => {
  const model = new spec.Model(spec);
  model.selectBoard('pulse');
  beginInspection(model);
  assert.ok(!model.inspection, 'inspection requires a complete board');
  model.setRegistration({ mount: { x: 1, y: -1, angle: 1 }, correction: { x: 1.02, y: -1, angle: 1 } });
  model.toggle();
  model.advance(model.remaining);
  const original = model.snapshot();
  beginInspection(model);
  const run = model.inspection;
  finishScan(model);
  assert.equal(run.results.length, 42);
  assert.ok(run.results.every(r => !r.issue && Math.abs(r.x - .02) < 1e-6));
  assert.ok(!model.canUndo && !model.selectBoard('practice'));
  practiceDefects(model);
  finishScan(model);
  const bad = run.results.flatMap((r, i) => r.issue ? [i] : []);
  assert.deepEqual(bad.map(i => run.results[i].issue), ['Missing part', 'Displaced part', 'Rotated part', 'Reversed LED']);
  assert.equal(observedSite(run, bad[0]), null);
  for (const i of bad) {
    inspectSite(model, i);
    model.advance(3);
    const { target } = run.sites[i];
    assert.ok(Math.hypot(model.x - target.x, model.y - target.y) < 1e-6);
    rework(model);
    model.advance(.3);
    assert.ok(observedSite(run, i).lift > 0);
    model.advance(1);
    assert.deepEqual(observedSite(run, i), target);
  }
  finishScan(model);
  assert.ok(run.results.every(r => !r.issue));
  endInspection(model);
  assert.deepEqual(model.snapshot(), original);
  model.toggleTest();
  assert.ok(model.testing);
});

test('Stopping a practice inspection during a scan returns to the completed board', () => {
  const model = new spec.Model(spec);
  model.toggle();
  model.advance(model.remaining);
  const pose = model.pose;
  const before = model.snapshot();
  beginInspection(model);
  practiceDefects(model);
  scanBoard(model);
  model.advance(.1);
  model.stop();
  assert.ok(!model.manual && !model.busy);
  assert.equal(model.pose, pose);
  assert.deepEqual(model.snapshot(), before);
});
