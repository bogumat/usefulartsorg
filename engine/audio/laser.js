// Open D1, 40 W upgrade. See docs/sound-study for the measured fan and
// pump spectra. The motor gains, mechanical clicks and timing are estimates.
const fan = { attack: .085, release: .12 };
const fanPeak = { ...fan, q: 4 };
const pump = { attack: .045, release: .07 };

function gantry(l, mix, line) {
  // Use simulated mm/s even during time-lapse. Parking after a through-cut
  // uses the rapid setting on each stepper, independently of the jog dial.
  let x, y;
  if (line) {
    const duration = line.until - line.time;
    x = Math.abs(line.u - line.x) / duration;
    y = Math.abs(line.v - line.y) / duration;
  } else if (l.jogging) {
    const rate = l.parking ? l.spec.laser.rapid : l.jogSpeed;
    x = l.steppers.X.moving ? rate : 0;
    y = l.steppers.Y.moving ? rate : 0;
  } else return;

  const speed = Math.hypot(x, y);
  if (!speed) return;
  // Approximate full-step excitation, 200 steps per 40 mm pulley turn.
  // Keep the belt audible at low cutting feeds, below the audible step rate.
  const drive = Math.min(1, Math.sqrt(speed / 120));
  if (x >= 4) mix.tone('stepX', 5 * x, .27 * drive * x / speed);
  if (y >= 4) mix.tone('stepY', 5 * y, .27 * drive * y / speed);
  mix.noise('belt', 680 + 2 * speed, .19 * drive);
}

export function laser(l, mix, state, dt) {
  // Click once when each part reaches its physical stop.
  if (state.arm !== undefined && state.arm !== l.arm && l.arm === +l.focus)
    mix.hit('focusArm', 1650, .23, .035);
  if (state.card !== undefined && state.card !== l.cardPosition && l.cardPosition === +l.cardInserted)
    mix.hit('card', 2900, .19, .023);
  state.arm = l.arm;
  state.card = l.cardPosition;

  const line = l.running ? l.current : null;
  gantry(l, mix, line);
  if (!line || l.program.frame) {
    state.fanHold = 0;
    return;
  }

  // The fans follow commanded power even when stock slides away. Neither
  // the optical beam nor the alignment light has a separate audible tone.
  const { op, profile } = line;
  const powered = (op === 'mark' || op === 'cut') && (profile ?? l.settings[op]).power > 0;
  state.fanHold = powered ? .25 : Math.max(0, (state.fanHold ?? 0) - dt);
  if (state.fanHold > 0) {
    mix.tone('fanA', 1182, .20, fan);
    mix.tone('fanB', 1203, .11, fan);
    mix.tone('fanA2', 2364, .12, fan);
    mix.tone('fanB2', 2406, .16, fan);
    mix.noise('fanWash', 2600, .33, fan);
    mix.noise('fanPeak', 2780, .47, fanPeak);
  }
  if (l.settings.air) {
    mix.tone('pump', 60, .36, pump);
    mix.tone('pump2', 120, .19, pump);
    mix.noise('nozzle', 2450, .33, pump);
  }
}
