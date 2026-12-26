import { E, stride, TIME } from '../processes/printing/print-path.js';
import { purge } from '../processes/printing/purge.js';

// Each mix contains three [Hz, gain] pairs and one [band centre, noise gain].
// Pitches follow the simulated mechanisms, independently of playback speed.
// These are deliberately quiet approximations, not recorded machine sounds.
function spindle(machine, lathe, cutting) {
  const { rpm } = machine.drive;
  const move = machine.job?.current;
  const feed = machine.cnc && machine.feeding && (!move || move.type === 'rapid' || move.type === 'feed');
  if (!rpm && !feed) return;
  const level = rpm ? .02 + Math.min(4000, rpm) * .000012 : 0;
  // Belt drive and chuck on the lathe, faster upper harmonics on the mill.
  const pitch = lathe ? 45 + rpm * .044 : 34 + rpm * .075;
  return [
    [pitch, level],
    [pitch * (lathe ? 1.51 : 2.02), level * .35],
    feed ? [move?.type === 'feed' ? 280 : 490, .012] : [pitch * (lathe ? 3 : 4.01), level * .14],
    [lathe ? 1300 : 2300, cutting && rpm ? .09 : 0],
  ];
}

function printer(p) {
  const fan = p.coverOff || p.coverMoving ? 0 : (p.fan || 0) / 100;
  const cooling = p.nozzle > 50;
  let a = 0, b = 0, extruding = !!p.feeding;
  if (p.calibration) {
    a = 154 * Math.cos(p.calibration * 1.4);
    b = -55 * Math.sin(p.calibration * .5);
  } else if (p.printing) {
    if (p.approach) a = 30;
    else if (!p.warming) {
      if (p.prime < purge.duration || p.run?.purge) extruding = true;
      else if (!p.elapsed || !p.run) a = 70;
      else {
        const { moves, timeFactor } = p.run.plan;
        const i = (p.run.index + 1) * stride;
        const dt = moves[i + TIME] * timeFactor;
        if (dt > 0) {
          a = (moves[i] - moves[i - stride]) * p.rate / dt;
          b = (moves[i+1] - moves[i+1 - stride]) * p.rate / dt;
          extruding = !!moves[i + E];
        }
      }
    }
  } else if (p.travel.size) {
    a = p.travel.get(p.axes.X)?.speed ?? p.travel.get(p.axes.Z)?.speed ?? 0;
    b = p.travel.get(p.axes.Y)?.speed ?? 0;
  }
  if (!a && !b && !extruding && !fan && !cooling) return;
  // CoreXY uses the sum and difference of the head's axis velocities.
  const motor = speed => [90 + Math.min(980, 2.2 * Math.abs(speed)), Math.min(.017, Math.abs(speed) * .001)];
  return [
    motor(a+b), motor(a-b),
    extruding ? [315, .009] : [150 + 110*fan, fan * .006],
    [800 + 780*fan, fan * .049 + (cooling ? .028 : 0)],
  ];
}

function laser(l) {
  if (!l.running && !l.jogging) return;
  // Use motor travel and airflow only. The projected beam itself is silent.
  const line = l.running && l.current;
  const motor = (axis, distance) => {
    const speed = line ? Math.abs(distance) / (line.until - line.time)
      : l.steppers[axis].moving ? l.jogSpeed : 0;
    return [70 + Math.min(900, 2.5 * speed), Math.min(.018, speed * .002)];
  };
  const air = l.running && !l.program.frame && l.settings.air;
  return [
    motor('X', line && line.u - line.x), motor('Y', line && line.v - line.y),
    [98, air ? .013 : 0], [air ? 1800 : 980, air ? .08 : .023],
  ];
}

function pickAndPlace(p) {
  const move = p.running && p.current;
  if (!move || move.end <= move.time) return;
  const { from, to, time, end } = move;
  // Derivative of the head's eased stroke in job seconds, independent of
  // playback speed. The two gantry motors follow X and Y separately.
  const t = (p.elapsed - time) / (end - time);
  const rate = 6 * t * (1 - t) / (end - time);
  const motor = distance => {
    const speed = Math.abs(distance) * rate;
    return [85 + 2.3 * speed, Math.min(.016, speed * .0006)];
  };
  const vacuum = p.held.some(part => part !== null);
  const valve = from.held.some((part, i) => part !== to.held[i]);
  const turning = from.angles.some((angle, i) => angle !== to.angles[i]);
  const stroke = to.z - from.z;
  const lane = p.feeding;
  // A short ratchet sound as each 4 mm sprocket hole passes the drive.
  const click = lane ? Math.exp(-12 * (p.feedDistance(lane) / 4 % 1)) : 0;
  if (!vacuum && !valve && !lane && !turning && !stroke && from.x === to.x && from.y === to.y) return;
  return [
    motor(to.x - from.x), motor(to.y - from.y),
    stroke ? motor(stroke) : turning ? [340, .009] : [105, vacuum ? .01 : 0],
    valve ? [2600, .085] : lane ? [1900, .025 + .105 * click] : [1100, vacuum ? .028 : 0],
  ];
}

function voice(ctx, output, type) {
  const level = ctx.createGain();
  level.gain.value = 0;
  level.connect(output);
  let pitch;
  if (type === 'noise') {
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const samples = source.buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    source.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    source.connect(band).connect(level);
    source.start();
    pitch = band.frequency;
  } else {
    const oscillator = ctx.createOscillator();
    oscillator.type = type;
    oscillator.connect(level);
    oscillator.start();
    pitch = oscillator.frequency;
  }
  let frequency, gain;
  return (hz, volume, now) => {
    if (hz !== frequency && volume) {
      if (frequency === undefined) pitch.value = hz;
      else pitch.setTargetAtTime(hz, now, .022);
      frequency = hz;
    }
    if (gain !== volume) {
      gain = volume;
      level.gain.setTargetAtTime(volume, now, .025);
    }
  };
}

export class MachineSound {
  constructor(profile) {
    this.profile = profile;
    this.enabled = false;
  }
  toggle() {
    // Only create or unlock audio on the user's explicit opt-in.
    if (!this.context) {
      if (!globalThis.AudioContext) return;
      try { this.context = new AudioContext(); }
      catch { return; } // Audio may be unavailable in an embedded web view.
      this.gain = this.context.createGain();
      this.gain.gain.value = 0;
      this.gain.connect(this.context.destination);
    }
    this.enabled = !this.enabled;
    if (this.enabled) this.wake();
    else this.quiet();
  }
  wake() {
    clearTimeout(this.sleepTimer);
    this.sleepTimer = null;
    if (this.sleeping || this.context.state === 'suspended') this.context.resume();
    this.sleeping = false;
  }
  quiet() {
    if (this.sleeping || this.sleepTimer) return;
    this.audible = false;
    this.gain.gain.setTargetAtTime(0, this.context.currentTime, .012);
    // Keep the context warm between adjacent moves, then stop DSP entirely.
    this.sleepTimer = setTimeout(() => {
      this.sleepTimer = null;
      this.sleeping = true;
      if (this.context.state !== 'closed') this.context.suspend();
    }, 160);
  }
  update(model, paused = false) {
    if (!this.enabled) return;
    let mix;
    if (!paused && model && model.powered !== false) {
      if (this.profile === 'printer') mix = printer(model);
      else if (this.profile === 'laser') mix = laser(model);
      else if (this.profile === 'pnp') mix = pickAndPlace(model);
      else {
        const volume = model.stock?.volume;
        mix = spindle(model, this.profile === 'lathe', this.stock === model.stock && volume > this.volume);
        this.stock = model.stock;
        this.volume = volume;
      }
    }
    if (!mix) {
      this.quiet();
      return;
    }
    const ctx = this.context;
    this.voices ??= ['triangle', 'sine', 'sine', 'noise'].map(type => voice(ctx, this.gain, type));
    if (!this.audible) {
      this.wake();
      this.audible = true;
      this.gain.gain.setTargetAtTime(1, ctx.currentTime, .012);
    }
    for (let i = 0; i < mix.length; i++) this.voices[i](mix[i][0], mix[i][1], ctx.currentTime);
  }
  dispose() {
    clearTimeout(this.sleepTimer);
    this.context?.close();
    this.enabled = this.audible = this.sleeping = false;
    this.sleepTimer = this.context = this.gain = this.voices = this.stock = null;
  }
}

// Preserve the original RPM-only API for existing workshop integrations.
export class MotorSound extends MachineSound {
  constructor() { super('mill'); }
  update(rpm) { super.update({ drive: { rpm } }); }
}
