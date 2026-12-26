// Run after npm run build. Compare frame times within one continuous cut.
// Report timings, but only assert behaviour: the refresh rate and GPU vary.
import assert from 'node:assert/strict';
import { chromium, firefox } from 'playwright-core';
import { serve } from '../server.mjs';
import { workshop } from '../validation/workshop.mjs';

function instrument() {
  localStorage.setItem('usefularts:music-muted', 'true');
  const devices = [];
  window.AudioContext = class extends AudioContext {
    constructor(...args) {
      const start = performance.now();
      super(...args);
      this.setup = performance.now() - start;
      devices.push(this);
    }
  };
  // A parallel analyser leaves the actual output path unchanged.
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...args) {
    if (dest === this.context.destination) {
      const scope = this.context.createAnalyser();
      connect.call(this, scope);
      const samples = new Float32Array(scope.fftSize);
      this.context.level = () => {
        scope.getFloatTimeDomainData(samples);
        return Math.sqrt(samples.reduce((sum, x) => sum + x*x, 0) / samples.length);
      };
    }
    return connect.call(this, dest, ...args);
  };
  window.readAudio = () => {
    const ctx = devices[0];
    return { count: devices.length, setup: ctx?.setup, state: ctx?.state, rms: ctx?.level?.() ?? 0 };
  };
  // Include the UI work in the timing. The CNC button gives the machine
  // its first gesture. Later clicks toggle sound during the cut.
  window.inputs = [];
  for (const type of ['pointerdown', 'click']) {
    window.addEventListener(type, event => {
      const target = event.target.closest('button');
      const first = type === 'pointerdown' && target?.closest('.configuration');
      if (!first && !(type === 'click' && target?.ariaLabel === 'Machine sound')) return;
      const action = first ? 'First input' : target.ariaPressed === 'true' ? 'Mute' : 'Unmute';
      const start = performance.now();
      window.addEventListener(type, () => {
        window.inputs.push({ action, dispatchMs: +(performance.now() - start).toFixed(2) });
      }, { once: true });
    }, true);
  }
}

async function sample() {
  const tick = () => new Promise(requestAnimationFrame);
  const progress = () => document.querySelector('.run-panel progress').position;
  const from = progress(), frames = [];
  let last = await tick(), peakRms = 0;
  const start = last;
  while (last - start < 2000) {
    const now = await tick();
    frames.push(now - last);
    peakRms = Math.max(peakRms, window.readAudio().rms);
    last = now;
  }
  frames.sort((a, b) => a - b);
  return {
    fps: Math.round(1000 * frames.length / (last - start)),
    p95ms: +frames[Math.floor(frames.length * .95)].toFixed(2),
    over50ms: frames.filter(ms => ms > 50).length,
    peakRms, progress: progress() - from,
  };
}

const browser = process.argv.includes('--firefox')
  ? await firefox.launch({ firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false } })
  : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const server = await serve();
try {
  const page = await browser.newPage({ viewport: { width: 1060, height: 760 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(instrument);
  const { button, run, speed, primary, advancePast } = workshop(page, 'sherline-5400');
  const sound = button('Machine sound');
  const asleep = () => page.waitForFunction(() => window.readAudio().state === 'suspended');
  await page.goto(server.origin + 'machine.html?id=sherline-5400');
  await run.waitFor();
  await page.locator('.loading').waitFor({ state: 'detached' });
  await asleep();
  const initial = await page.evaluate(() => window.readAudio());
  console.log(browser.version(), 'device setup during load (ms)', initial.setup);
  assert.equal(initial.count, 1);
  await button('Highlights').click();
  assert.equal(await page.evaluate(() => window.readAudio().state), 'suspended');
  await button('CNC').click();
  await page.locator('#tool').selectOption({ label: '2 mm end mill' });
  await speed.press('Home');
  await page.getByLabel('G-code file', { exact: true }).setInputFiles({
    name: 'bench.nc', mimeType: 'text/plain',
    buffer: Buffer.from('G21 G90\nM3 S1200\nG1 Z-1 F60\nG1 X15 F60\nG0 Z4\nM5\nM30'),
  });
  await button('Preview bench.nc').waitFor();
  await primary.click();
  await advancePast(.17);
  const active = await page.evaluate(sample);
  await sound.click();
  await asleep();
  const muted = await page.evaluate(sample);
  await sound.click();
  await page.waitForFunction(() => window.readAudio().rms > .0001);
  await button('Pause simulation').click();
  await asleep();
  await button('Resume simulation').click();
  await page.waitForFunction(() => window.readAudio().rms > .0001);
  const resumed = await page.evaluate(sample);
  console.table(await page.evaluate(() => window.inputs));
  console.table({ active, muted, resumed });
  assert.ok(active.progress > 0 && muted.progress > 0 && resumed.progress > 0);
  assert.ok(active.peakRms > .0001 && muted.peakRms < .00001 && resumed.peakRms > .0001);
  await page.locator('#workshop .back').click();
  await page.waitForURL('**/#machines');
  await asleep();
  assert.equal(await page.evaluate(() => window.readAudio().count), 1);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
}
