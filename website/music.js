import { audioDevice } from './audio-device.js';

const control = document.querySelector('.music');
const button = control.querySelector('button');
const { loop: url, preference } = document.querySelector('script[data-loop]').dataset;
const level = .06;
let context, gain, source, buffer, loading, sleepTimer;
let muted = false, failed = false;
// Also track preparation that starts later, e.g. after a saved mute.
export let prepared;
try { muted = localStorage.getItem(preference) === 'true'; } catch {}

function isPlaying() {
  return !muted && context?.state === 'running' && !!(source || loading);
}

function update() {
  const playing = isPlaying();
  control.classList.toggle('playing', playing);
  button.setAttribute('aria-label', playing ? 'Mute music' : muted ? 'Unmute music' : 'Play music');
}

function start(resume = false) {
  if (muted || failed || document.hidden) return;
  if (!context) {
    try { context = audioDevice.open(); }
    catch {
      failed = true;
      return;
    }
    gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(context.destination);
    context.onstatechange = () => {
      if (context.state === 'running') start();
      update();
    };
  }
  // A gesture can unlock playback while the first download is still in flight.
  clearTimeout(sleepTimer);
  audioDevice.wake(gain, resume);
  if (source || loading) return;
  prepared = prepareLoop();
}

async function prepareLoop() {
  loading = true;
  update();
  try {
    // Prepare the loop on arrival, even if autoplay has to wait for a gesture.
    if (!buffer) {
      // Unmuting can start the download after the workshop is already in use.
      document.dispatchEvent(new Event('musicloadstart'));
      const response = await fetch(url, { priority: 'high' });
      if (!response.ok) throw new Error(response.statusText);
      buffer = await context.decodeAudioData(await response.arrayBuffer());
    }
    if (context.state !== 'running' || muted || document.hidden) return;
    source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopEnd = 75; // 40 bars at 128 BPM, excluding any encoder padding
    source.connect(gain);
    source.start();
    gain.gain.setTargetAtTime(level, context.currentTime, .12);
  } catch (error) {
    source = null;
    // An unavailable file or decoder mustn't keep the machine awake,
    // or trigger another download every time a motor starts.
    failed = true;
    audioDevice.sleep(gain);
    console.warn('Music unavailable', error);
  } finally {
    loading = false;
    update();
  }
}

button.addEventListener('click', () => {
  failed = false;
  muted = isPlaying();
  try { localStorage.setItem(preference, String(muted)); } catch {}
  if (!muted) start(true);
  if (source) gain.gain.setTargetAtTime(muted ? 0 : level, context.currentTime, .018);
  if (muted) sleepTimer = setTimeout(() => audioDevice.sleep(gain), 120);
  update();
});

function unlock(event) {
  if (muted || control.contains(event.target) || context?.state === 'running') return;
  start(true);
}

if (window.AudioContext) {
  control.hidden = false;
  update();
  start();
  document.addEventListener('click', unlock, true);
  document.addEventListener('keydown', unlock, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      // The machine may still be fading on the shared device.
      gain?.gain.setValueAtTime(0, context.currentTime);
      audioDevice.sleep(gain);
    } else if (!muted) {
      start(true);
      if (source) gain.gain.setTargetAtTime(level, context.currentTime, .018);
    }
  });
}
