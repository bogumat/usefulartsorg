import { toothCount } from '../processes/cutters.js';

// Spectral anchors and paired cuts are in docs/sound-study. Gains, stepper
// timbre and tool resonances are estimates. All rates use simulated seconds.
function millDrive(mix, drive, shaft) {
  const level = .82 * Math.min(1.22, .35 + .65 * Math.sqrt(drive.rpm / 1000)) * Math.min(1, drive.rpm / 70);
  // The 120 Hz buzz persists across the dial sweep. Only the moving
  // components follow the spindle through coast-down.
  if (drive.enabled !== false) mix.tone('buzz', 120, .13 * level);
  if (shaft >= 4) mix.tone('pulley', 5 * shaft, .16 * level);
  if (shaft >= 2) mix.tone('motor', 10 * shaft, .1 * level);
  const whine = 52 * shaft;
  const resonance = 1 / (1 + ((whine - 2150) / 340) ** 2);
  if (whine >= 20) mix.tone('whine', whine, (.045 + .09 * resonance) * level);
  mix.noise('belt', 280 + 8 * shaft, .33 * level, { pulse: shaft, depth: .19 });
  mix.noise('brushes', 900 + 30 * shaft, (.3 + .14 * level) * level);
}

const glide = { glide: .045 };
const contact = { attack: .012, release: .065 };

function latheDrive(mix, drive, shaft) {
  // The two measured line spacings belong to the rocker settings. The
  // belt changes chuck speed independently. Keep the same winding on coast.
  const fast = drive.setting === 'fast';
  const fraction = drive.rpm / (drive.target || 920);
  // Interpolate through the measured speeds to keep a rocker change
  // monotonic even when the motor is already spinning.
  const belt = drive.belt;
  const spacing = !belt ? (fast ? 118 : 83) * fraction
    : drive.rpm <= belt.slow ? 83 * drive.rpm / belt.slow
    : 83 + 35 * (drive.rpm - belt.slow) / (belt.fast - belt.slow);
  const level = (fast ? 1.18 : 1) * Math.min(1, Math.sqrt(fraction));
  for (const order of [7, 8, 9, 11]) {
    if (spacing * order >= 20) mix.tone('drive' + order, spacing * order, .115 * level, glide);
  }
  if (23 * spacing >= 20) mix.tone('whine', 23 * spacing, (fast ? .091 : .042) * level, glide);
  mix.noise('brushes', Math.max(80, 9 * spacing), .29 * level, { ...glide, q: 2 });
  mix.noise('air', Math.max(250, 48 * spacing), .37 * level, { ...glide, q: 1.5 });
  mix.noise('belt', 240 + 5 * shaft, .19 * level, { pulse: shaft, depth: .23 });
}

function cncFeed(m, mix) {
  if (!m.cnc || m.job?.paused) return;
  let move = m.job?.current;
  if (m.sample) {
    const { path, elapsed } = m.sample;
    const i = path.findIndex(([end], index) => index && elapsed <= end);
    const [start, from] = path[i-1], [end, to] = path[i];
    move = { from, to, seconds: end - start };
  }
  const { stepsPerTurn, feedRate, jogRate } = m.spec.cnc;
  let fastest = 0;
  for (const id of ['X', 'Y', 'Z']) {
    let speed = 0;
    if (move?.seconds > 0) speed = Math.abs(move.to[id] - move.from[id]) / move.seconds;
    else if (m.steppers[id].moving) speed = (m.drive.enabled ? feedRate : jogRate) / 60;
    if (!speed) continue;
    const steps = Math.min(8000, speed * stepsPerTurn / m.axes[id].spec.pitch);
    if (steps >= 20) mix.tone('step' + id, steps, .13 * Math.min(1, Math.sqrt(steps / 500)));
    fastest = Math.max(fastest, steps);
  }
  if (fastest) {
    const level = .12 * Math.min(1, Math.sqrt(fastest / 200));
    mix.noise('screw', 520 + Math.min(fastest, 1600), level, { pulse: fastest / 4, depth: .25 });
  }
}

// A slow feed crosses the height field in small, intermittent bites. Average
// volume over 55 ms and bridge gaps shorter than a cell and 100 ms. A handwheel
// moves in wall time even if the operator turned up program playback.
function millContact(m, previous, removed, dt) {
  const { stock, axes } = m;
  const z = axes?.Z.position;
  if (removed > 0) {
    previous.x = axes?.X.position;
    previous.y = axes?.Y.position;
    previous.z = z;
  } else if (removed < 0 || m.drive.enabled === false || z > previous.z ||
      Math.abs(axes?.X.position - previous.x) >= stock.dx ||
      Math.abs(axes?.Y.position - previous.y) >= stock.dz) {
    previous.gap = Infinity;
  }
  const entry = removed > 0 && previous.gap >= .12;
  previous.gap = removed > 0 ? 0 : previous.gap + dt;
  if (previous.gap >= .1) {
    previous.rate = 0;
    return false;
  }
  const speed = m.sample || m.feeding ? m.playback ?? 1 : 1;
  const rate = removed / (dt * speed);
  previous.rate += (rate - previous.rate) * -Math.expm1(-dt / .055);
  return entry;
}

function millCut(m, mix, shaft, rate, entry) {
  const material = m.stock.spec?.material;
  const bright = material === 'Aluminium';
  // A light skim still excites the tool. Compress the wide range from a
  // finishing feed to a full-width plunge without normalising away load.
  const load = (.32 + .68 * Math.sqrt(rate / (rate + 12))) * (material === 'Acetal' ? .63 : 1);
  const pulse = shaft * (m.tool ? toothCount(m.tool) : 2);
  const texture = { ...contact, pulse, depth: .92 };
  mix.noise('cut', 480 + 1.35 * pulse, .91 * load, { ...texture, q: 2.5 });
  mix.noise('rasp', (bright ? 1650 : 1080) + pulse, (bright ? .49 : .4) * load, { ...texture, q: 2 });

  // The tooth rate itself can be below 40 Hz. Carry the rhythm up into
  // the measured midrange, with a little once-per-turn unevenness.
  const ripple = { ...contact, pulse: shaft, depth: .35 };
  if (pulse >= 20) mix.tone('teeth', pulse, .23 * load, ripple);
  if (2 * pulse >= 20) mix.tone('teeth2', 2 * pulse, .27 * load, ripple);
  if (5 * pulse >= 20) mix.tone('teeth5', 5 * pulse, .31 * load, ripple);
  if (10 * pulse >= 20) mix.tone('teeth10', 10 * pulse, .29 * load, ripple);
  if (entry) mix.hit('entry', 650, .5 * load, .052, .12);
}

function latheCut(m, mix, shaft, rate, drill) {
  const material = m.stock.spec?.material;
  const bright = material === 'Aluminium';
  const load = Math.sqrt(rate / (rate + (drill ? 12 : 100))) * (material === 'Acetal' ? .63 : 1);
  const pulse = shaft * (drill ? 2 : 1);
  const groove = !drill && m.tool?.shape === 'groove';
  const texture = { ...contact, pulse, depth: drill ? .52 : groove ? .22 : .08 };
  const radius = drill ? drill.radius : Math.abs(m.axes.X.position);
  const surface = Math.min(1, 2 * Math.PI * radius * shaft / 1500);
  // A fine brass cut lifts the 3–4 kHz band before the lower growl builds.
  mix.noise('rasp', (bright ? 3700 : 3100) + 650 * surface, .54 * load, { ...texture, q: 3 });
  mix.noise('cut', 360 + 370 * surface, .9 * load ** 1.5, texture);
  if (drill || groove) {
    const width = drill ? drill.diameter : 2 * m.tool.radius;
    mix.noise('edge', 1800 + 1300 / width, .34 * load, { ...texture, q: 6 });
  }
}

export function spindle(m, mix, state, dt = 1/60, lathe) {
  const { stock, drive } = m;
  if (!state.machining || state.machining.stock !== stock) {
    state.machining = { stock, volume: stock?.volume, gap: Infinity, rate: 0 };
  }
  const previous = state.machining;
  const removed = stock ? stock.volume - previous.volume : 0;
  // A drill replaces the bore profile even when widening an existing hole.
  // A fitted bit alone says nothing about whether the quill is cutting.
  const drill = stock?.bore !== previous.bore && m.slides?.tailstock?.bit;
  previous.volume = stock?.volume;
  previous.bore = stock?.bore;
  if (!lathe) cncFeed(m, mix);
  if (removed > 0 && stock.parted && lathe) mix.hit('breakthrough', 2100, .18, .03, .1);
  if (!(drive.rpm > 0) || m.job?.paused) {
    previous.gap = Infinity;
    previous.rate = 0;
    return;
  }
  const shaft = drive.rpm / 60;
  dt = Math.max(dt, .001);
  if (lathe) {
    latheDrive(mix, drive, shaft);
    if (removed > 0 && !stock.parted) latheCut(m, mix, shaft, removed / (dt * (m.playback ?? 1)), drill);
  } else {
    millDrive(mix, drive, shaft);
    if (!stock) return;
    const entry = millContact(m, previous, removed, dt);
    if (previous.rate > 0) millCut(m, mix, shaft, previous.rate, entry);
  }
}
