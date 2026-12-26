// Levels in the profiles are relative RMS. Keep the workshop below the
// music even with the drive, tool and a few short impacts sounding together.
const level = .00265;

// One immutable noise bed for all workshops on the same device.
const beds = new WeakMap();
export function whiteNoise(ctx) {
  const existing = beds.get(ctx);
  if (existing) return existing;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  beds.set(ctx, buffer);
  return buffer;
}

function voice(ctx, output, noise, now) {
  const amp = ctx.createGain();
  // Anchor the ramp on the audio timeline. Firefox can otherwise
  // start a new source at unity during its first rendering quantum.
  amp.gain.setValueAtTime(0, now);
  amp.connect(output);
  if (!noise) {
    const source = ctx.createOscillator();
    source.connect(amp);
    source.start();
    return { source, pitch: source.frequency, amp };
  }
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  source.connect(band).connect(amp);
  source.start(0, Math.random() * noise.duration);
  return { source, pitch: band.frequency, q: band.Q, amp };
}

function pulsate(ctx, amp, output, hz, now) {
  const pulse = ctx.createOscillator(), depth = ctx.createGain();
  const mod = ctx.createGain();
  depth.gain.setValueAtTime(0, now);
  pulse.connect(depth).connect(mod.gain);
  pulse.frequency.value = hz;
  pulse.start();
  // Modulate the existing gain proportionally, including its release.
  amp.disconnect();
  amp.connect(mod).connect(output);
  return { modulator: pulse, pulse: pulse.frequency, depth: depth.gain };
}

// One persistent voice per named component. A profile only needs to
// describe what's sounding this frame. Omitted voices release on their own.
export class Mixer {
  constructor(ctx, output) {
    this.ctx = ctx;
    // Keep the full attenuation on a dedicated, unautomated gain.
    // Startup, mute ramps and voice changes all stay behind this trim.
    this.output = ctx.createGain();
    this.output.gain.value = level;
    this.output.connect(output);
    this.voices = new Map();
    this.hits = new Map();
    this.until = 0;
  }
  begin(now = this.ctx.currentTime) {
    this.now = now;
    this.active = this.struck = false;
    for (const v of this.voices.values()) v.used = false;
  }
  noise(name, hz, rms, options) {
    this.buffer ??= whiteNoise(this.ctx);
    this.play(name, hz, rms, options, this.buffer);
  }
  tone(name, hz, rms, options) {
    this.play(name, hz, rms, options);
  }
  play(name, hz, rms, { q = 1, pulse = 0, depth = 0, attack = .018, release = .04, glide = .022 } = {}, noise) {
    const { ctx, now } = this;
    if (!(hz > 0 && rms > 0)) return;
    hz = Math.min(hz, .45 * ctx.sampleRate);
    let v = this.voices.get(name);
    if (!v) {
      v = voice(ctx, this.output, noise, now);
      this.voices.set(name, v);
    }
    v.used = this.active = true;
    v.release = release;
    const pitchChanged = hz !== v.hz;
    const normalise = !v.scale || (noise && (pitchChanged || q !== v.quality)) || depth !== v.amount;
    if (pitchChanged) {
      if (v.hz === undefined) v.pitch.setValueAtTime(hz, now);
      else v.pitch.setTargetAtTime(hz, now, glide);
      v.hz = hz;
    }
    if (noise && q !== v.quality) {
      v.q.setValueAtTime(q, now);
      v.quality = q;
    }
    if (depth && !v.pulse) {
      Object.assign(v, pulsate(ctx, v.amp, this.output, pulse, now));
    }
    if (v.pulse) {
      if (pulse && v.rate !== pulse) v.pulse.setTargetAtTime(pulse, now, glide);
      if (v.amount !== depth) v.depth.setTargetAtTime(depth, now, attack);
      v.rate = pulse;
    }
    v.amount = depth;
    // Unity-peak bandpass energy is alpha / (1 + alpha) for unit
    // variance white noise. Uniform [-1,1] noise has variance 1/3.
    if (normalise) {
      const alpha = noise ? Math.sin(2 * Math.PI * hz / ctx.sampleRate) / (2 * q) : 0;
      const power = noise ? alpha / (1 + alpha) / 3 : .5;
      v.scale = 1 / Math.sqrt(power * (1 + depth * depth / 2));
    }
    // Compare with the last scheduled value so small changes accumulate.
    // Ignore under 0.05 dB of jitter from discrete stock samples.
    const gain = rms * v.scale;
    if (!v.gain || Math.abs(gain - v.gain) > .005 * v.gain) {
      v.amp.gain.setTargetAtTime(gain, now, attack);
      v.gain = gain;
    }
  }
  hit(name, hz, strength, seconds, ring = .25) {
    const { now, ctx } = this;
    // A short, damped resonance over a dry contact. Vary the pitch
    // slightly so successive clicks don't sound like a repeated sample.
    let hit = this.hits.get(name);
    if (hit && now < hit.next) return;
    // Retain just the latest shape per control. A handwheel drag can fire
    // twenty times a second. Only the short-lived playback node must be new.
    if (!hit || hit.hz !== hz || hit.strength !== strength || hit.seconds !== seconds || hit.ring !== ring) {
      const buffer = this.impact(hz, strength, seconds, ring);
      hit = { hz, strength, seconds, ring, buffer };
      this.hits.set(name, hit);
    }
    hit.next = now + Math.max(.045, seconds * .65);
    const source = ctx.createBufferSource();
    source.buffer = hit.buffer;
    const rate = .97 + .06 * Math.random();
    source.playbackRate.value = rate;
    source.connect(this.output);
    source.start(now);
    this.struck = true;
    this.until = Math.max(this.until, now + seconds / rate);
  }
  impact(hz, strength, seconds, ring) {
    const { ctx } = this;
    const buffer = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    const omega = 2 * Math.PI * hz / ctx.sampleRate;
    const damping = Math.min(1, 2 * omega);
    let tap = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = i / samples.length;
      tap += damping * (Math.random() * 2 - 1 - tap);
      const envelope = Math.min(1, i / (.001 * ctx.sampleRate)) * Math.exp(-6 * t);
      samples[i] = strength * 6 * envelope * (ring * Math.sin(omega * i) + (1 - ring) * tap);
    }
    return buffer;
  }
  // A shared context may still be playing music. Explicitly stop all looped
  // sources, including the oscillators driving gain parameters.
  stop() {
    for (const v of this.voices.values()) {
      v.source.stop();
      v.modulator?.stop();
    }
    this.voices.clear();
    this.until = 0;
  }
  end() {
    for (const v of this.voices.values()) {
      if (v.used || !v.gain) continue;
      v.gain = 0;
      v.amp.gain.setTargetAtTime(0, this.now, v.release);
      this.until = Math.max(this.until, this.now + 6 * v.release);
    }
  }
}
