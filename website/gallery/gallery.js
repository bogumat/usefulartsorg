import { observeTerrain } from '../topography.js';
import { machines } from 'machine-catalogue';
import { posterUrl } from '../../engine/rendering/model-assets.js';

const grid = document.querySelector('.grid');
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

// Reserve the much larger models for cards that are about to enter view.
const preload = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    preload.unobserve(entry.target);
    const card = cards.get(entry.target);
    observeTerrain(entry.target.querySelector('.terrain'), card.machine.id);
    if (navigator.connection?.saveData || !window.WebGL2RenderingContext) continue;
    import('./turntable.js')
      .then(module => module.loadMachine(card.machine.id))
      .then(draw => {
        card.draw = draw;
        const plate = entry.target.querySelector('.mode');
        plate.textContent = '3D';
        plate.dataset.tone = 'ok';
        schedule();
      })
      .catch(error => console.warn('Showing still preview for ' + card.machine.id, error));
  }
}, { rootMargin: '64px 0px' });

const viewport = new IntersectionObserver(entries => {
  for (const entry of entries) {
    const card = cards.get(entry.target);
    if (entry.isIntersecting) visible.add(card);
    else visible.delete(card);
  }
  schedule();
});

machines.forEach((definition, index) => {
  const machine = { azimuth: 30, elevation: 18, ...definition };
  const element = template.content.firstElementChild.cloneNode(true);
  const canvas = element.querySelector('.stage canvas');
  const number = String(index + 1).padStart(2, '0');
  const card = { machine, canvas, angle: machine.azimuth };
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
