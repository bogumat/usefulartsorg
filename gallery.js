import { observeTerrain } from './topography.js';
// Refresh the external catalogue with each gallery or catalogue revision.
const { machines } = await import('./machines/catalogue.js' + new URL(import.meta.url).search);

const grid = document.querySelector('.grid');
const template = document.querySelector('#card');
const count = String(machines.length).padStart(2, '0');
document.querySelector('.count').textContent = count + (machines.length === 1 ? ' model' : ' models');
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

// Load a little before a card enters view. Keep the poster on unsupported devices.
const preload = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    preload.unobserve(entry.target);
    const card = cards.get(entry.target);
    observeTerrain(entry.target.querySelector('.terrain'), card.machine.id);
    import('./turntable.js' + new URL(import.meta.url).search)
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
}, { rootMargin: '240px 0px' });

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
  const poster = './machines/' + machine.id + '.webp' + new URL(import.meta.url).search;
  const number = String(index + 1).padStart(2, '0');
  const card = { machine, canvas, poster, number, angle: machine.azimuth };
  element.querySelector('img').src = poster;
  element.querySelector('.number').textContent = number;
  element.querySelector('.kind').textContent = machine.kind;
  element.querySelector('.model').textContent = machine.model;
  element.querySelector('a').href = './machine.html?id=' + encodeURIComponent(machine.id);
  grid.append(element);
  cards.set(element, card);
  preload.observe(element);
  viewport.observe(element);
  resize.observe(canvas);
});
