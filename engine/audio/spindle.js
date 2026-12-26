import { toothCount } from '../processes/cutters.js';

// Spectral anchors and paired cuts are in docs/sound-study. Gains, stepper
// timbre and tool resonances are estimates. All rates use simulated seconds.
function millDrive(mix, drive, shaft) {
  const level = Math.min(1.22, .35 + .65 * Math.sqrt(drive.rpm / 1000)) * Math.min(1, drive.rpm / 70);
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

function cut(m, mix, shaft, rate, lathe, drill, entry) {
  const material = m.stock.spec?.material;
  const plastic = material === 'Acetal';
  const bright = material === 'Aluminium';
  // Saturate a large handwheel jump. These reference rates (mm³/s)
  // keep a light finishing pass much quieter than a full-width plunge.
  const load = Math.sqrt(rate / (rate + (drill ? 12 : lathe ? 100 : 22))) * (plastic ? .63 : 1);
  const edges = lathe ? (drill ? 2 : 1) : (m.tool ? toothCount(m.tool) : 2);
  const pulse = shaft * edges;
  const groove = lathe && !drill && m.tool?.shape === 'groove';
  const depth = drill ? .52 : groove ? .22 : lathe ? .08 : .67;
  const texture = { ...contact, pulse, depth };
  if (lathe) {
    const radius = drill ? drill.radius : Math.abs(m.axes.X.position);
    const surface = Math.min(1, 2 * Math.PI * radius * shaft / 1500);
    // A fine brass cut lifts the 3–4 kHz band before the lower growl builds.
    mix.noise('rasp', (bright ? 3700 : 3100) + 650 * surface, .54 * load, { ...texture, q: 3 });
    mix.noise('cut', 360 + 370 * surface, .9 * load ** 1.5, texture);
    if (drill || groove) {
      const width = drill ? drill.diameter : 2 * m.tool.radius;
      mix.noise('edge', 1800 + 1300 / width, .34 * load, { ...texture, q: 6 });
    }
  } else {
    // Strong mid-band flute strikes over a much weaker upper scrape.
    mix.noise('cut', 420 + 1.4 * pulse, .9 * load, texture);
    mix.noise('rasp', (bright ? 1650 : 980) + pulse, (bright ? .43 : .33) * load, texture);
    if (pulse >= 20) mix.tone('teeth', pulse, .26 * load, contact);
    if (entry) mix.hit('entry', 490, .43 * load, .052, .12);
  }
}

export function spindle(m, mix, state, dt = 1/60, lathe) {
  const { stock, drive } = m;
  const previous = state.machining ??= { gap: Infinity };
  const removed = stock && stock === previous.stock ? stock.volume - previous.volume : 0;
  // A drill replaces the bore profile even when widening an existing hole.
  // A fitted bit alone says nothing about whether the quill is cutting.
  const drill = stock?.bore !== previous.bore && m.slides?.tailstock?.bit;
  previous.stock = stock;
  previous.volume = stock?.volume;
  previous.bore = stock?.bore;
  if (!lathe) cncFeed(m, mix);
  if (removed > 0 && stock.parted && lathe) mix.hit('breakthrough', 2100, .18, .03, .1);
  if (!(drive.rpm > 0) || m.job?.paused) {
    previous.gap = Infinity;
    return;
  }
  const shaft = drive.rpm / 60;
  if (lathe) latheDrive(mix, drive, shaft);
  else millDrive(mix, drive, shaft);
  if (removed > 0 && !stock.parted) {
    const seconds = Math.max(dt, .001) * (m.playback ?? 1);
    cut(m, mix, shaft, removed / seconds, lathe, drill, previous.gap >= .12);
    previous.gap = 0;
  } else previous.gap += dt;
}
