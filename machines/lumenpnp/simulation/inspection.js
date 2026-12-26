import { transform } from './registration.js';

// Inspection is a reversible exercise on the completed assembly. The job,
// loaded reels and Undo history are left intact, even during a repair.
const limits = { position: .3, angle: 5 };
const nominal = { x: 0, y: 0, angle: 0 };
const ease = t => t * t * (3 - 2 * t);

function samples(sites) {
  const defects = new Map();
  const led = sites.findIndex(site => site.kind === 'led');
  if (led >= 0) defects.set(led, { ...nominal, angle: 180 });
  const examples = [{ ...nominal, missing: true }, { x: .7, y: -.55, angle: 0 }, { ...nominal, angle: 26 }];
  for (let i = 0; i < sites.length && examples.length; i++) {
    if (!defects.has(i)) defects.set(i, examples.shift());
  }
  return defects;
}

// Use the same world poses for drawing and measurement. The expected centre
// follows the physical board. The placement follows the measured correction.
export function observedSite(run, index) {
  const { actual, target } = run.sites[index];
  if (run.repaired.has(index)) return target;
  const offset = run.defects.get(index) ?? nominal;
  const repairing = run.repair && run.index === index;
  if (offset.missing && !repairing) return null;
  const t = repairing ? ease(run.repair.elapsed / run.repair.duration) : 0;
  const start = offset.missing ? target : actual;
  const blend = key => (start[key] + offset[key]) * (1 - t) + target[key] * t;
  return {
    x: blend('x'), y: blend('y'), angle: blend('angle'),
    lift: repairing ? offset.missing ? 3 * (1 - t) : 1.6 * Math.sin(Math.PI * t) : 0,
  };
}

function measure(run) {
  const { target, kind } = run.sites[run.index];
  const part = observedSite(run, run.index);
  if (!part) return { issue: 'Missing part' };
  const x = part.x - target.x, y = part.y - target.y;
  const angle = (part.angle - target.angle + 540) % 360 - 180;
  const issue = kind === 'led' && Math.abs(angle) > 175 ? 'Reversed LED'
    : Math.abs(angle) > limits.angle ? 'Rotated part'
    : Math.hypot(x, y) > limits.position ? 'Displaced part' : '';
  return { issue, x, y, angle };
}

function visit(model, index) {
  const run = model.inspection;
  run.index = index;
  const { x, y } = run.sites[index].target;
  const distance = Math.hypot(x - model.x, y - model.y);
  run.travel = { x: model.x, y: model.y, elapsed: 0, duration: Math.max(.16, distance / 185) };
  run.wait = 0;
}

export function beginInspection(model) {
  if (!model.complete || model.manual || model.testing) return;
  const { board, placements, lanes } = model.nominal;
  const { mount, correction } = model.registration;
  const sites = placements.map(p => ({
    ref: p.ref, kind: p.kind ?? p.type, lane: lanes.find(l => l.type === p.type),
    target: transform(p, board, mount), actual: transform(p, board, correction),
  }));
  const run = {
    sites, index: 0, start: model.pose, zoom: model.downZoom, travel: null, wait: 0,
    scanning: false, repair: null, training: false, defects: new Map(),
    repaired: new Set(), results: sites.map(() => null),
  };
  model.inspection = run;
  model.downZoom = 2;
  visit(model, 0);
  return run;
}

export function endInspection(model) {
  const run = model.inspection;
  if (!run) return;
  model.downZoom = run.zoom;
  model.pose = run.start;
  model.inspection = null;
}

export function practiceDefects(model) {
  const run = model.inspection;
  if (!run || run.repair) return;
  run.training = !run.training;
  run.defects = run.training ? samples(run.sites) : new Map();
  run.scanning = false;
  run.results.fill(null);
  run.repaired.clear();
  visit(model, 0);
}

export function inspectSite(model, index) {
  const run = model.inspection;
  if (!run || !Number.isInteger(index) || !run.sites[index] || run.repair) return;
  run.scanning = false;
  visit(model, index);
}

export function scanBoard(model) {
  const run = model.inspection;
  if (!run || run.repair) return;
  run.scanning = !run.scanning;
  if (run.scanning) {
    const next = run.results.indexOf(null);
    if (next < 0) run.results.fill(null);
    visit(model, Math.max(next, 0));
  }
}

export function rework(model) {
  const run = model.inspection;
  if (!run || run.travel || run.repair || !run.results[run.index]?.issue) return;
  run.scanning = false;
  run.repair = { elapsed: 0, duration: .85 };
}

// Keep every camera stop visible, independent of assembly time-lapse.
export function advanceInspection(model, dt) {
  const run = model.inspection;
  const { travel, repair, index, results } = run;
  if (repair) {
    repair.elapsed = Math.min(repair.duration, repair.elapsed + dt);
    if (repair.elapsed < repair.duration) return;
    run.repaired.add(index);
    run.repair = null;
    results[index] = measure(run);
  } else if (travel) {
    travel.elapsed += dt;
    const t = ease(Math.min(1, travel.elapsed / travel.duration));
    const { x, y } = run.sites[index].target;
    model.pose = { ...run.start, x: travel.x + t * (x - travel.x), y: travel.y + t * (y - travel.y) };
    if (t < 1) return;
    run.travel = null;
    results[index] = measure(run);
    run.wait = .38;
  } else if (run.scanning) {
    run.wait -= dt;
    if (run.wait > 0) return;
    const next = results.indexOf(null);
    if (next < 0) run.scanning = false;
    else visit(model, next);
  }
}
