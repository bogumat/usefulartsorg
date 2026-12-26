import { manualFeedRate } from '../processes/printing/extrusion.js';
import { E, stride, TIME } from '../processes/printing/print-path.js';
import { purge } from '../processes/printing/purge.js';

// See docs/sound-study for the P1P recordings. Motor orders, gains and
// handling sounds are estimates. All velocities below are in simulated mm/s.
const fan = { attack: .11, release: .14, glide: .12 };
const drive = { attack: .008, release: .035, glide: .012 };
const frame = { q: 9, ...drive };
const calibration = { pulse: 16, depth: .85 };
const rattle = { pulse: 16, depth: .8, q: 3 };
const { transfer } = purge; // XY moves in the first half, Z throughout.
const wipeEnd = purge.duration + purge.wipe;
const wipeSpeed = 31 * Math.PI / purge.wipe;
const slope = (t, duration) => t > 0 && t < 1 ? 6 * t * (1 - t) / duration : 0;

function velocity(p, s) {
  if (p.calibration) {
    const t = p.calibration; // counts down
    return [-154 * Math.cos(t * 1.4), 55 * Math.sin(t * .5), 2.16 * Math.cos(t * .12), 0];
  }
  const { X, Y, Z } = p.axes;
  if (!p.printing) {
    const speed = axis => p.travel.get(axis)?.speed ?? 0;
    return [speed(X), speed(Y), speed(Z), (p.feeding?.direction ?? 0) * manualFeedRate];
  }
  // Differentiate the eased approach and transfer. Heating may continue
  // after the axes stop. The wipe is a single out-and-back roller pass.
  if (p.approach) {
    const { x, y, z, time } = p.origin;
    const t = 1 - p.approach / time, xy = slope(5 * t, time / 5);
    return [(128 + purge.x - x) * xy, (143 - purge.z - y) * xy, (36 - z) * slope(t, time), 0];
  }
  if (p.warming) return [0, 0, 0, 0];
  if (p.prime < purge.duration) return [0, 0, 0, manualFeedRate];
  if (p.prime < wipeEnd) {
    const phase = Math.PI * (p.prime - purge.duration) / purge.wipe;
    return [wipeSpeed * Math.cos(phase), 0, 0, 0];
  }
  if (p.prime < wipeEnd + transfer) {
    const first = p.run?.point(0) ?? { x: 42, y: 0, z: .2 };
    const t = (p.prime - wipeEnd) / transfer, xy = slope(t * 2, transfer / 2);
    return [(first.x - purge.x) * xy, (first.y + purge.z - 15) * xy, (first.z - 36) * slope(t, transfer), 0];
  }
  if (p.run) {
    const { moves, timeFactor } = p.run.plan;
    const i = (p.run.index + 1) * stride;
    const seconds = moves[i + TIME] * timeFactor;
    if (!(seconds > 0)) return [0, 0, 0, 0];
    const rate = p.rate / seconds;
    const axis = k => (moves[i + k] - moves[i + k - stride]) * rate;
    return [axis(0), axis(1), axis(2), moves[i + E] * rate];
  }
  // Older saved vases have an elapsed-time cursor but no G-code.
  const factor = s.elapsed > 0 && p.elapsed > s.elapsed ? p.rate / (p.elapsed - s.elapsed) : 0;
  return [(X.position - (s.x ?? X.position)) * factor, (Y.position - (s.y ?? Y.position)) * factor, 0, 4 * p.rate];
}

function motor(mix, name, speed, count = 1) {
  if (speed < .1) return;
  // Approximate 200 full steps per 40 mm of belt travel. At very slow
  // feeds each step excites the frame individually.
  const level = Math.sqrt(count * Math.min(1, speed / 115));
  const hz = Math.min(5000, 5 * speed);
  if (hz >= 30) mix.tone(name, hz, .48 * level, drive);
  else mix.tone(name, 500, .15 * level, { ...drive, pulse: hz, depth: .9 });
  if (hz >= 60) mix.tone(name + '-half', hz / 2, .15 * level, drive);
}

function motion(p, mix, s, dt) {
  const [x, y, z, e] = velocity(p, s);
  const speed = Math.hypot(x, y);
  const change = Math.hypot(x - (s.vx ?? x), y - (s.vy ?? y));
  // Briefly excite the same structural band on corners and reversals.
  // A continuous envelope avoids spawning an impact per toolpath segment.
  s.kick = speed ? Math.max(Math.min(1, change / 240), (s.kick ?? 0) * Math.exp(-dt / .04)) : 0;
  s.vx = x;
  s.vy = y;
  if (speed > .1) {
    // Combine equal rates by power. Two independently gliding oscillators
    // could otherwise cancel or double on a straight X or Y move.
    const a = Math.abs(x + y), b = Math.abs(x - y);
    motor(mix, 'motor-a', a, a === b ? 2 : 1);
    if (a !== b) motor(mix, 'motor-b', b);
    const level = Math.min(1, Math.sqrt(speed / 135));
    mix.noise('frame', 500, level * (.30 + .14 * s.kick), frame);
    mix.noise('belts', 780 + Math.min(1100, speed * 3), level * (.27 + .12 * s.kick), drive);
  }
  if (Math.abs(z) > .1) {
    const level = Math.min(1, Math.sqrt(Math.abs(z) / 12));
    const hz = Math.min(2400, Math.max(60, 450 * Math.abs(z) / 12));
    mix.tone('bed', hz, .39 * level, drive);
    mix.tone('bed-half', hz / 2, .085 * level, drive);
  }
  if (e) {
    const level = Math.min(1, Math.sqrt(Math.abs(e) / manualFeedRate));
    const hz = Math.min(1600, 90 + 56 * Math.abs(e));
    mix.tone('extruder', e < 0 ? hz * 1.4 : hz, level * (e < 0 ? .21 : .14), drive);
    if (p.ams) mix.noise('ams-feed', 680, .095 * level, drive);
  }
  if (p.calibration) {
    mix.tone('calibration', 476, .32, calibration);
    mix.noise('rattle', 1380, .21, rattle);
  }
  if (p.printing && p.prime >= purge.duration && p.prime < wipeEnd && Math.abs(x) > .1)
    mix.noise('wiper', 1860, .32 * Math.abs(x) / wipeSpeed, drive);
}

function hardware(p, mix, s, manual) {
  const x = p.axes.X.position, y = p.axes.Y.position, z = p.axes.Z.position;
  const waste = p.waste.at(-1)?.id ?? 0;
  const tool = p.banks ? p.run?.tool : p.feed;
  if (s.x !== undefined) {
    // Empty-bed jogs can complete synchronously, with no running motor to sample.
    if (s.manual && manual && s.started === p.started && (x !== s.x || y !== s.y || z !== s.z)) {
      const xy = Math.hypot(x - s.x, y - s.y), dz = Math.abs(z - s.z);
      mix.hit('jog', xy ? 500 : 450, .32, Math.min(.14, .035 + (xy + dz) * .006), .8);
    }
    if ((p.coverOff && !s.coverOff) || (!p.coverTravel && s.coverTravel)) mix.hit('cover', 1710, .42, .054);
    if ((p.sheetOff && !s.sheetOff) || (!p.sheetTravel && s.sheetTravel)) mix.hit('sheet', 820, .5, .095);
    if (p.plateLift && !s.lift) mix.hit('flex', 720, .24, .09);
    if (!p.plateLift && s.lift) mix.hit('reseat', 395, .47, .09);
    if (s.started && !p.started && p.parts.nextId > s.nextId) mix.hit('release', 1580, .58, .065);
    if (s.card !== p.panel.inserted) mix.hit('card', 2650, .2, .025);
    if (s.ams !== p.ams) mix.hit('ams', 580, .48, .095);
    else if (p.ams && p.lid.value !== s.lid && !p.lid.moving) mix.hit('lid', 960, .32, .06);
    if (s.loaded !== p.loaded || (p.ams && p.printing && s.printing && s.tool !== tool))
      mix.hit('feed-change', p.loaded ? 780 : 1040, .37, .15, .55);
    if (waste > s.waste && (p.printing || s.printing)) mix.hit('purge', 1120, .48, .065);
  }
  s.x = x;
  s.y = y;
  s.z = z;
  s.manual = manual;
  s.elapsed = p.elapsed;
  s.coverOff = p.coverOff;
  s.coverTravel = p.coverTravel;
  s.sheetOff = p.sheetOff;
  s.sheetTravel = p.sheetTravel;
  s.lift = p.plateLift;
  s.started = p.started;
  s.nextId = p.parts.nextId;
  s.card = p.panel.inserted;
  s.ams = p.ams;
  s.lid = p.lid.value;
  s.loaded = p.loaded;
  s.printing = p.printing;
  s.tool = tool;
  s.waste = waste;
}

export function printer(p, mix, state, dt = 0) {
  const previous = state.printer ??= {};
  const manual = !p.printing && !p.calibration && !p.travel.size;
  if (manual && !p.feeding) previous.vx = previous.vy = previous.kick = 0;
  else motion(p, mix, previous, dt);
  hardware(p, mix, previous, manual);
  if (p.nozzle > 50) {
    mix.noise('hotend-air', 1920, .23, fan);
    mix.tone('hotend-spin', 1240, .045, fan);
  }
  if (!p.coverOff && !p.coverMoving && p.fan > 0) {
    const fraction = p.fan / 100;
    mix.noise('part-air', 930 + 1240 * fraction, .37 * fraction, fan);
    mix.tone('part-spin', 330 * fraction, .075 * fraction, fan);
  }
}
