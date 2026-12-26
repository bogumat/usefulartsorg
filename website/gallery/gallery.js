import { observeTerrain } from '../topography.js';
import { machines } from 'machine-catalogue';
import { posterUrl } from '../../engine/rendering/model-assets.js';

const grid = document.querySelector('.grid');
const landing = document.querySelector('#landing');
const template = document.querySelector('#card');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const cards = new Map();
const visible = new Set();
let frame;
let lastTime;

function schedule() {
  if (!frame && !document.hidden && visible.size) {
    frame = requestAnimationFrame(render);
  }
}

function render(now) {
  frame = null;
  const elapsed = Math.min(now - (lastTime ?? now), 80);
  if (!reduced.matches && lastTime && elapsed < 32) {
    schedule();
    return;
  }
  lastTime = now;
  let animating = false;
  for (const card of visible) {
    if (!card.draw) continue;
    if (!reduced.matches) {
      card.angle -= elapsed * .009; // 40 seconds per turn
      animating = true;
    }
    card.draw(card.canvas, card.angle, card.machine.elevation);
  }
  if (animating) schedule();
}

reduced.addEventListener('change', schedule);
document.addEventListener('visibilitychange', schedule);
const resize = new ResizeObserver(schedule);

// Start the stills as visitors head for the gallery. Native lazy loading
// handles the later rows, but would fetch the first rows on the intro.
function showPosters() {
  for (const [element, { machine }] of cards) {
    const image = element.querySelector('img');
    if (element === grid.firstElementChild) image.loading = 'eager';
    image.src = posterUrl(machine.id);
  }
  approach.disconnect();
  down.removeEventListener('pointerenter', showPosters);
  down.removeEventListener('focus', showPosters);
}
const down = document.querySelector('.down');
down.addEventListener('pointerenter', showPosters);
down.addEventListener('focus', showPosters);
// Exclude the shared edge when the full-height intro just touches the gallery.
const approach = new IntersectionObserver(entries => {
  if (entries.some(entry => entry.isIntersecting)) showPosters();
}, { rootMargin: '0px 0px -1px' });
approach.observe(document.querySelector('#machines'));

// Give audio the first use of the connection. A failed track or unavailable
// player must still leave the gallery usable.
export const readyFor3D = import(document.querySelector('script[data-loop]').src)
  .then(player => player.prepared)
  .catch(error => console.warn('Music unavailable', error));

// Keep just one preview in flight. A workshop bypasses this loop and can
// reuse the active transfer if it needs the same model.
let loading = false;
function canPreview() {
  return visible.size && !document.hidden && !landing.hidden &&
    !navigator.connection?.saveData && !!window.WebGL2RenderingContext;
}

async function loadPreviews() {
  if (loading || !canPreview()) return;
  loading = true;
  try {
    await readyFor3D;
    if (!canPreview()) return;
    const { loadMachine, previewBytes } = await import('./turntable.js');
    while (canPreview()) {
      // Recheck the viewport after each download. Prefer a visitor's target,
      // then smaller files so the first preview can start rotating sooner.
      const waiting = [...visible].filter(card => !card.requested);
      if (!waiting.length) break;
      const card = waiting.find(item => item.element.matches(':hover, :focus-within'))
        ?? waiting.sort((a, b) => previewBytes(a.machine.id) - previewBytes(b.machine.id))[0];
      card.requested = true;
      try {
        card.draw = await loadMachine(card.machine.id);
        const plate = card.element.querySelector('.mode');
        plate.textContent = '3D';
        plate.dataset.tone = 'ok';
        schedule();
      } catch (error) {
        console.warn('Showing still preview for ' + card.machine.id, error);
      }
    }
  } catch (error) {
    console.warn('Showing still previews', error);
  } finally {
    loading = false;
  }
}
document.addEventListener('visibilitychange', loadPreviews);

const preload = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    preload.unobserve(entry.target);
    const card = cards.get(entry.target);
    observeTerrain(entry.target.querySelector('.terrain'), card.machine.id);
  }
}, { rootMargin: '64px 0px' });

const viewport = new IntersectionObserver(entries => {
  for (const entry of entries) {
    const card = cards.get(entry.target);
    if (entry.isIntersecting) visible.add(card);
    else visible.delete(card);
  }
  loadPreviews();
  schedule();
});

machines.forEach((definition, index) => {
  const machine = { azimuth: 30, elevation: 18, ...definition };
  const element = template.content.firstElementChild.cloneNode(true);
  const canvas = element.querySelector('.stage canvas');
  const number = String(index + 1).padStart(2, '0');
  const card = { machine, element, canvas, angle: machine.azimuth };
  element.querySelector('.number').textContent = number;
  element.querySelector('.kind').textContent = machine.kind;
  element.querySelector('.model').textContent = machine.model;
  element.querySelector('.level').textContent = machine.level;
  element.querySelector('a').href = './machine.html?id=' + encodeURIComponent(machine.id);
  grid.append(element);
  cards.set(element, card);
  preload.observe(element);
  viewport.observe(element);
  resize.observe(canvas);
});
