// Render representative, steady actions through the real Web Audio graph.
// Run from the repository root with Chrome and ffmpeg available.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { chromium, firefox } from 'playwright-core';
import { definitions } from '../build/definitions.js';
import { Machine } from '../../engine/mechanics/machine.js';
import { parsePrint } from '../../engine/processes/printing/print-gcode.js';
import { spindle } from '../../engine/audio/spindle.js';
import { laser } from '../../engine/audio/laser.js';
import { printer } from '../../engine/audio/printer.js';

function poses() {
  const examples = new Map();
  function capture(label, profile, model, state = {}) {
    const calls = [];
    const mix = {};
    for (const type of ['tone', 'noise', 'hit']) mix[type] = (...args) => calls.push([type, ...args]);
    profile(model, mix, state, 1/60, model.spec === definitions['unimat-3']);
    examples.set(label, calls);
  }
  for (const id of ['sherline-5400', 'unimat-3']) {
    const m = new Machine(definitions[id]), state = {};
    const lathe = id === 'unimat-3';
    if (!lathe) m.changeTool(m.process.tools[0]);
    m.setPower(m.drive, lathe ? 'fast' : 'on');
    m.advance(2);
    capture(id + ' free', spindle, m, state);
    // A controlled removal rate in mm³/s, with the default blank and tool.
    m.stock.volume += (lathe ? 100 : 40) / 60;
    capture(id + ' cutting', spindle, m, state);
  }
  const p = new definitions['bambu-p1p'].Model(definitions['bambu-p1p']);
  p.selectPrint(parsePrint('G90\nM83\nG1 Z0.2 F600\nG1 X100 E4 F6000\nG1 X150 Y50 E3'));
  p.toggle();
  p.advance(p.remaining - p.printDuration + .4);
  capture('P1P straight', printer, p);
  p.advance(.8);
  capture('P1P diagonal', printer, p);
  p.stop();
  p.fan = 100;
  capture('P1P fans', printer, p);
  const l = new definitions['xtool-d1'].Model(definitions['xtool-d1']);
  l.toggle(true);
  capture('D1 framing', laser, l);
  l.stop();
  l.toggle();
  l.advance(l.current.until + .02);
  assert.ok(l.firing);
  capture('D1 cutting + air', laser, l);
  l.settings.air = false;
  capture('D1 cutting', laser, l);
  return examples;
}

function measure(args, input) {
  const { status, stderr, error } = spawnSync('ffmpeg', ['-nostats', ...args, '-f', 'null', '-'], { input });
  if (error) throw error;
  assert.equal(status, 0, stderr.toString());
  const summary = stderr.toString().split('Summary:').at(-1);
  return Number(summary.match(/I:\s+([-\d.]+) LUFS/)[1]);
}

const music = readdirSync('website/assets').find(name => name.endsWith('.mp3'));
const level = readFileSync('website/music.js', 'utf8').match(/const level = ([.\d]+);/)[1];
const baseline = measure(['-i', 'website/assets/' + music, '-af', 'volume=' + level + ',ebur128']);
console.log('Site music', baseline, 'LUFS');
const examples = poses();
const bundle = await build({ entryPoints: ['engine/audio/mixer.js'], globalName: 'audio', bundle: true, write: false });
const browser = process.argv.includes('--firefox')
  ? await firefox.launch()
  : await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  for (const [name, calls] of examples) {
    const pcm = await page.evaluate(async calls => {
      const ctx = new OfflineAudioContext(1, 48000 * 3, 48000);
      const mix = new audio.Mixer(ctx, ctx.destination);
      mix.begin();
      for (const [type, ...args] of calls) mix[type](...args);
      mix.end();
      const samples = (await ctx.startRendering()).getChannelData(0);
      if (samples.some(x => !Number.isFinite(x) || Math.abs(x) > .035))
        throw Error('Invalid output or unexpected peak over −29 dBFS');
      const bytes = new Uint8Array(samples.buffer);
      let raw = '';
      for (let i = 0; i < bytes.length; i += 16384) raw += String.fromCharCode(...bytes.subarray(i, i + 16384));
      return btoa(raw);
    }, calls);
    const loudness = measure(['-f', 'f32le', '-ar', '48000', '-ac', '1', '-i', 'pipe:0',
      '-af', 'pan=stereo|c0=c0|c1=c0,ebur128'], Buffer.from(pcm, 'base64'));
    console.log(name.padEnd(24), loudness, 'LUFS', (baseline - loudness).toFixed(1), 'LU under music');
    assert.ok(loudness > -70 && loudness <= baseline - 8, name + ' outside mix range');
  }
} finally {
  await browser.close();
}
