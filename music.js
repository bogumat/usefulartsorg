// A single audio clock for the lifetime of the tab, independent of either view.
const control = document.querySelector('.music');
const button = control.querySelector('button');
const url = document.querySelector('script[data-loop]').dataset.loop;
const preference = 'usefularts:music-muted';
const level = .06;
let context, gain, source, loading;
let muted = false;
try { muted = localStorage.getItem(preference) === 'true'; } catch {}

function isPlaying() {
  return !muted && context?.state === 'running' && !!(source || loading);
}

function update() {
  const playing = isPlaying();
  control.classList.toggle('playing', playing);
  button.setAttribute('aria-label', playing ? 'Mute music' : muted ? 'Unmute music' : 'Play music');
}

async function start(resume = false) {
  if (muted || document.hidden) return;
  if (!context) {
    context = new AudioContext();
    gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(context.destination);
    context.onstatechange = () => {
      if (context.state === 'running') start();
      update();
    };
  }
  // A blocked page can remain suspended until a real click, tap or keystroke.
  if (context.state !== 'running') {
    if (resume) context.resume().catch(update);
    return;
  }
  if (source || loading) return;
  loading = true;
  update();
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(response.statusText);
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopEnd = 75; // 40 bars at 128 BPM, excluding any encoder padding
    source.connect(gain);
    source.start();
    if (!muted) gain.gain.setTargetAtTime(level, context.currentTime, .12);
  } catch (error) {
    source = null;
    console.warn('Music unavailable', error);
  } finally {
    loading = false;
    update();
  }
}

button.addEventListener('click', () => {
  muted = isPlaying();
  try { localStorage.setItem(preference, String(muted)); } catch {}
  if (!muted) start(true);
  if (source) gain.gain.setTargetAtTime(muted ? 0 : level, context.currentTime, .018);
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
    if (document.hidden) context?.suspend().catch(update);
    else start(true);
  });
}
