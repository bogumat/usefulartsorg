import { Mixer } from './mixer.js';
import { spindle } from './spindle.js';
import { printer } from './printer.js';
import { laser } from './laser.js';
import { hardware, impacts } from './handling.js';

export class MachineSound {
  constructor(profile, enabled = false) {
    this.profile = profile;
    this.enabled = enabled;
    this.state = {};
  }
  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) this.unlock();
    else this.quiet();
  }
  // Called from a pointer or keyboard gesture. No audio graph on page load.
  unlock() {
    if (!this.enabled) return;
    if (!this.context) {
      try { this.context = new AudioContext(); }
      catch {
        this.enabled = false;
        return;
      }
      this.gain = this.context.createGain();
      this.gain.gain.setValueAtTime(0, this.context.currentTime);
      this.gain.connect(this.context.destination);
      this.mix = new Mixer(this.context, this.gain);
    }
    this.wake();
    this.sleepSoon();
  }
  wake() {
    clearTimeout(this.sleepTimer);
    this.sleepTimer = null;
    if (this.sleeping || this.context.state === 'suspended') this.context.resume();
    this.sleeping = false;
  }
  sleepSoon() {
    if (this.sleeping || this.sleepTimer) return;
    // Keep the context warm between moves and let the last impact ring
    // out even if the simulation no longer requests animation frames.
    const delay = Math.max(160, (this.mix.until - this.context.currentTime) * 1000 + 30);
    this.sleepTimer = setTimeout(() => {
      this.sleepTimer = null;
      this.sleeping = true;
      if (this.context.state !== 'closed') this.context.suspend();
    }, delay);
  }
  quiet() {
    if (!this.context) return;
    this.state = {};
    this.last = undefined;
    this.mix.begin();
    this.mix.end();
    if (this.audible) {
      this.gain.gain.setTargetAtTime(0, this.context.currentTime, .009);
      this.audible = false;
    }
    this.sleepSoon();
  }
  update(model, paused = false) {
    if (!this.enabled || !this.context) return;
    if (paused || !model || model.powered === false) return this.quiet();
    const { mix, state, profile } = this;
    mix.begin();
    const dt = Math.min(model.drive ? .08 : .25, mix.now - this.last || 1/60);
    this.last = mix.now;
    if (profile === 'printer') printer(model, mix, state, dt);
    else if (profile === 'laser') laser(model, mix, state, dt);
    else {
      spindle(model, mix, state, dt, profile === 'lathe');
      if (model.fixture) hardware(model, mix, state);
    }
    impacts(model, mix, state);
    mix.end();
    if (mix.active || mix.struck) {
      if (this.sleepTimer || this.sleeping) this.wake();
      if (!this.audible) {
        this.gain.gain.setTargetAtTime(1, mix.now, .003);
        this.audible = true;
      }
    }
    if (!mix.active) this.sleepSoon();
  }
  dispose() {
    clearTimeout(this.sleepTimer);
    this.context?.close();
    this.enabled = this.audible = this.sleeping = false;
    this.sleepTimer = this.context = this.gain = this.mix = null;
    this.state = {};
    this.last = undefined;
  }
}

// Preserve the original RPM-only API for existing workshop integrations.
export class MotorSound extends MachineSound {
  constructor() { super('mill'); }
  update(rpm) { super.update({ drive: { rpm } }); }
}
