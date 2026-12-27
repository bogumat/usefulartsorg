import test from 'node:test';
import assert from 'node:assert/strict';
import spec from '../../machines/xtool-d1/simulation/definition.js';
import { laser } from '../audio/laser.js';

function workshop() {
  const l = new spec.Model(spec), state = {};
  function listen(dt = 1/60) {
    const voices = {};
    const record = (name, hz, level) => {
      assert.ok(hz > 0 && Number.isFinite(hz) && level > 0 && Number.isFinite(level));
      assert.ok(!(name in voices));
      voices[name] = { hz, level };
    };
    laser(l, { tone: record, noise: record, hit: record }, state, dt);
    return voices;
  }
  return { l, listen };
}

test('D1 · aiming is silent and only driven axes sound during jog, framing and parking', () => {
  const { l, listen } = workshop();
  l.spot = true;
  l.move('X', 100);
  assert.deepEqual(listen(), {});
  l.jog('X', 1);
  const jog = listen();
  assert.equal(jog.stepX.hz, 5 * l.jogSpeed);
  assert.equal(jog.stepY, undefined);
  l.parking = true;
  assert.equal(listen().stepX.hz, 5 * spec.laser.rapid);
  l.advance(1);
  l.toggle(true);
  const frame = listen();
  assert.ok(frame.belt);
  assert.equal(frame.fanA, undefined);
  assert.equal(frame.pump, undefined);
  l.stop();
  assert.deepEqual(listen(), {});
});

test('D1 · head cooling bridges short gaps independently of travel speed, stock and air assist', () => {
  const { l, listen } = workshop();
  l.settings.custom = [[[-1, 0], [-.8, 0]], [[.8, 0], [1, 0]]];
  l.toggle();
  const travel = listen();
  assert.equal(travel.pump.hz, 60);
  assert.equal(travel.pump2.hz, 120);
  assert.equal(travel.fanA, undefined);
  l.advance(l.current.until + .02);
  assert.ok(l.firing);
  const marking = listen();
  assert.equal(marking.fanA.hz, 1182);
  assert.equal(marking.fanB2.hz, 2406);
  l.moveSheet(l.sheet, 155, 0);
  assert.equal(l.firing, false);
  l.timeScale = 100;
  assert.deepEqual(listen(), marking);
  l.timeScale = 1;
  l.settings.air = false;
  l.advance(.1);
  assert.equal(l.current.op, 'travel');
  const gap = listen(.1);
  assert.ok(gap.fanWash);
  assert.equal(gap.nozzle, undefined);
  assert.equal(gap.pump, undefined);
  l.advance(.2);
  assert.equal(listen(.2).fanWash, undefined);
  l.stop();
  assert.deepEqual(listen(), {});
});

test('D1 · focus arm and microSD stops click once on arrival', () => {
  const { l, listen } = workshop();
  assert.deepEqual(listen(), {});
  l.toggleFocus();
  l.toggleCard();
  l.advance(.1);
  assert.deepEqual(listen(), {});
  l.advance(.2);
  assert.deepEqual(Object.keys(listen()), ['focusArm']);
  l.advance(.3);
  assert.deepEqual(Object.keys(listen()), ['card']);
  assert.deepEqual(listen(), {});
});
