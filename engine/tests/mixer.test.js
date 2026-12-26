import test from 'node:test';
import assert from 'node:assert/strict';
import { Mixer } from '../audio/mixer.js';

function recorder() {
  const starts = [], gains = [];
  const param = { setValueAtTime() {}, setTargetAtTime() {} };
  const node = { connect(next) { return next; } };
  const ctx = {
    sampleRate: 48000,
    createGain: () => ({ ...node, gain: { ...param, setTargetAtTime(value) { gains.push(value); } } }),
    createOscillator: () => ({ ...node, frequency: param, start() {} }),
    createBiquadFilter: () => ({ ...node, frequency: param, Q: param }),
    createBuffer: (_, length) => ({ duration: length / ctx.sampleRate, getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => ({ ...node, playbackRate: {}, start() { starts.push(this); } }),
  };
  return { mix: new Mixer(ctx, {}), starts, gains };
}

test('each handwheel click starts a fresh source and reuses the waveform until its shape changes', () => {
  const { mix, starts } = recorder();
  for (const [i, strength] of [.16, .16, .32, .32].entries()) {
    mix.begin(i * .05);
    mix.hit('wheel', 540, strength, .074, .12);
    mix.end();
  }
  assert.equal(new Set(starts).size, 4);
  const [a, b, c, d] = starts.map(source => source.buffer);
  assert.equal(a, b);
  assert.notEqual(b, c);
  assert.equal(c, d);
});

test('small gain changes accumulate relative to the last scheduled gain', () => {
  const { mix, gains } = recorder();
  for (const [i, rms] of [.5, .501, .502, .503, .504].entries()) {
    mix.begin(i / 60);
    mix.tone('motor', 500, rms);
    mix.end();
  }
  assert.equal(gains.length, 2);
  assert.ok(Math.abs(gains[1] / gains[0] - .503 / .5) < 1e-12);
});

test('noise gain compensates for changes in both filter frequency and Q', () => {
  const { mix, gains } = recorder();
  for (const [i, [hz, q]] of [[500, 1], [2000, 1], [2000, 3]].entries()) {
    mix.begin(i / 60);
    mix.noise('belt', hz, .3, { q });
    mix.end();
  }
  assert.equal(gains.length, 3);
  assert.ok(gains[1] < gains[0]);
  assert.ok(gains[2] > gains[1]);
});
