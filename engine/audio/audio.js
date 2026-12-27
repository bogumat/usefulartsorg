import { Mixer, whiteNoise } from './mixer.js';
import { spindle } from './spindle.js';
import { printer } from './printer.js';
import { laser } from './laser.js';
import { pickAndPlace } from './pnp.js';
import { hardware, impacts } from './handling.js';

export class MachineSound {
  constructor(profile, enabled = false, device = null) {
    this.profile = profile;
    this.enabled = enabled;
    this.device = device;
    this.state = {};
  }
  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) this.unlock();
    else this.quiet();
  }
  // Open the device during model loading, even for a remembered mute.
  // Otherwise the first unmute can block a running job on device setup.
  // No machine graph or voices until an operator gesture.
  prepare() {
    if (!this.device || this.context) return;
    let ctx;
    try { ctx = this.device.open(); } catch { return; }
    this.device.sleep(this);
    if (this.enabled && globalThis.requestIdleCallback) {
      this.idle = requestIdleCallback(() => {
        if (this.enabled) whiteNoise(ctx);
        this.idle = null;
      });
    }
  }
  unlock() {
    if (!this.enabled) return;
    if (!this.context) {
      try { this.context = this.device ? this.device.open() : new AudioContext(); }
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
    if (this.device) this.device.wake(this);
    else if (this.sleeping || this.context.state === 'suspended') this.context.resume();
    this.sleeping = false;
  }
  sleepSoon() {
    if (this.sleeping || this.sleepTimer) return;
    // Keep the context warm between moves and let the last impact ring
    // out even if the simulation no longer requests animation frames.
    const tail = (this.mix.until - this.context.currentTime) * 1000 + 30;
    const delay = this.audible ? Math.max(550, tail) : 160;
    this.sleepTimer = setTimeout(() => {
      this.sleepTimer = null;
      this.sleeping = true;
      if (this.device) {
        this.mix.stop();
        this.device.sleep(this);
      } else if (this.context.state !== 'closed') this.context.suspend();
    }, delay);
  }
  quiet() {
    if (!this.context || this.last === undefined) return;
    this.state = {};
    this.last = undefined;
    this.mix.begin();
    this.mix.end();
    if (this.audible) {
      this.gain.gain.setTargetAtTime(0, this.context.currentTime, .009);
      this.audible = false;
      // A master fade is much shorter than the natural release of a
      // fan. Don't keep a silent graph alive for the whole release.
      clearTimeout(this.sleepTimer);
      this.sleepTimer = null;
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
    else if (profile === 'pnp') pickAndPlace(model, mix);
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
    if (this.idle != null) cancelIdleCallback(this.idle);
    if (this.device) {
      this.mix?.stop();
      this.gain?.disconnect();
      this.device.sleep(this);
    } else this.context?.close();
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
