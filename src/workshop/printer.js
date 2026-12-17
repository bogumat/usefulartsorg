import { Actuator, Axis, clamp, tau } from './mechanics.js';
import { purge, releaseWaste, fall } from './purge.js';
import { PrinterPanel } from './printer-panel.js';
import { bedOrigin, LooseParts, printerSupports } from './parts.js';
import { defaultFilaments, filamentTypes, hexColour, validFilament } from './filament.js';

// One full revolution per 0.20 mm layer. Time is integrated along the
// fluted contour, including a slower first lap for bed adhesion.
import { around, layerHeight, segments, speeds, timeScales } from './print-profile.js';
export { around, clock, turns, segments, timeScales } from './print-profile.js';
export function printPoint(step) {
  const phase = Math.max(0, step) / segments,
    angle = (tau * step) / around;
  const radius = 38 + 10 * Math.sin(phase * tau) + 4 * Math.cos(7 * angle - 12 * phase);
  return {
    x: radius * Math.cos(angle),
    y: radius * Math.sin(angle),
    z: step < 0 ? 0 : Math.max(layerHeight, (step * layerHeight) / around),
  };
}
const times = new Float64Array(segments + 1),
  distances = new Float64Array(segments + 1);
let prev = printPoint(0);
for (let i = 1; i <= segments; i++) {
  const p = printPoint(i);
  const d = Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
  times[i] = times[i - 1] + d / (i <= around ? 40 : 100);
  distances[i] = distances[i - 1] + d;
  prev = p;
}
export const duration = times[segments];
export const releaseLift = 32;
// The back of the spring sheet stays seated. At the vase, use the
// displacement and tangent of the sheet's parabolic bend.
export const plateRise = (lift, z) => lift * ((z+128)/265)**2;
export const plateAngle = lift => -Math.atan(2*lift*128/(265*265));

function printedVase(palette, runs) {
  const height = printPoint(segments).z;
  const bands = Array.from({ length: 8 }, (_,i) => {
    const phase = (i+.5)/8;
    return 42 + 10*Math.sin(phase*tau);
  });
  const types = runs.map(([index]) => filamentTypes[palette[index].material].name);
  return { spec: { length:104, width:104, height, material:[...new Set(types)].join(' / ') },
    bands, palette, runs };
}

const ambient = 25;
const transfer = 3,
  ready = purge.duration + purge.wipe + transfer;
const ease = f => f * f * (3 - 2 * f);
const mix = (a, b, f) => a + (b - a) * ease(clamp(f, 0, 1));
const towards = (from, to, delta) => from + clamp(to - from, -delta, delta);

export class Printer {
  constructor(spec) {
    this.spec = spec;
    this.axes = Object.fromEntries(spec.axes.map(axis => [axis.id, new Axis(axis)]));
    this.lid = new Actuator(spec.ams.lid);
    this.parts = new LooseParts(printerSupports());
    this.filaments = defaultFilaments(spec);
    this.ams = true;
    this._slot = 3;
    this.jogSize = 10;
    this.timeScale = 1;
    this.waste = [];
    this.reelTravel = this.filaments.map(() => 0);
    this.nozzle = this.bed = ambient;
    this.hours = this.fanAngle = 0;
    this.panel = new PrinterPanel(this);
    this.clear();
  }
  get busy() {
    return (
      this.printing ||
      this.parts.active || this.liftingPlate || this.plateLift > 0 ||
      this.fan > 0 ||
      this.lid.moving ||
      this.calibration > 0 ||
      this.nozzle !== Math.max(ambient, this.hotend) ||
      this.bed !== Math.max(ambient, this.heatbed) ||
      this.waste.some(p => !p.resting)
    );
  }
  get done() {
    return this.layers.length === segments;
  }
  get occupied() {
    const [,y,z] = bedOrigin(this);
    return this.parts.items.some(({ position: [px,py,pz] }) =>
      Math.abs(px) < 177 && Math.abs(pz-z) < 177 && py > y-45);
  }
  liftPlate(lift) {
    if (!this.done) return;
    this.plateLift = clamp(lift,0,releaseLift);
    this.holdingPlate = true;
    if (this.plateLift < releaseLift) return;
    const runs = [];
    for (const index of this.layers) {
      if (runs.at(-1)?.[0] === index) runs.at(-1)[1]++;
      else runs.push([index,1]);
    }
    const position = bedOrigin(this);
    position[1] += plateRise(releaseLift,0);
    const half = plateAngle(releaseLift)/2;
    this.parts.create(printedVase(this.palette, runs), position, { x:Math.sin(half), y:0, z:0, w:Math.cos(half) });
    // Clear only the deposition path. Parking here would move the bed
    // under a newly released print if it had been jogged after finishing.
    this.clearJob();
    this.releasePlate();
  }
  releasePlate() { this.holdingPlate = this.liftingPlate = false; }
  get feed() {
    return this.ams ? this.slot : 0;
  }
  get slot() {
    return this._slot;
  }
  set slot(index) {
    if (!Number.isInteger(index) || !this.spec.ams.slots[index]) return;
    const previous = this.profile;
    this._slot = index;
    this.updateTargets(previous);
  }
  get reel() {
    return this.ams ? this.slot : this.spec.ams.slots.length;
  }
  get filament() {
    return this.filaments[this.reel];
  }
  get profile() {
    return filamentTypes[this.filament.material];
  }
  updateTargets(previous) {
    if (previous !== this.profile && this.started && !this.done) {
      this.hotend = this.profile.hotend;
      this.heatbed = this.profile.bed;
    }
  }
  setMaterial(material) {
    if (typeof material !== 'string' || !Object.hasOwn(filamentTypes, material) || material === this.filament.material) return;
    const previous = this.profile;
    this.filaments[this.reel] = { ...this.filament, material };
    this.updateTargets(previous);
  }
  setColour(index, value) {
    const colour = hexColour(value);
    if (!colour || !Number.isInteger(index) || !this.filament.colours[index] || colour === this.filament.colours[index]) return;
    const colours = [...this.filament.colours];
    colours[index] = colour;
    this.filaments[this.reel] = { ...this.filament, colours };
  }
  // Only store settings that actually reached the plate. Editing a reel
  // replaces its settings, leaving earlier passes and purges untouched.
  depositionIndex() {
    const f = this.filament;
    if (this.lastFilament !== f) {
      const index = this.palette.findIndex(p => p.material === f.material &&
        p.colours[0] === f.colours[0] && (p.material !== 'silk' || p.colours.every((c, i) => c === f.colours[i])));
      this.lastIndex = index === -1 ? this.palette.push(f) - 1 : index;
      this.lastFilament = f;
    }
    return this.lastIndex;
  }
  get rate() {
    return speeds[this.mode] / 100;
  }
  get warming() {
    if (!this.started || this.done) return 0;
    return Math.max(0, (this.hotend - this.nozzle) / 5, (this.heatbed - this.bed) / 1.25);
  }
  get remaining() {
    const preparation = this.started
      ? Math.max(this.warming, this.approach)
      : Math.max(
          0,
          ((this.hotend < 170 ? this.profile.hotend : this.hotend) - this.nozzle) / 5,
          ((this.heatbed || this.profile.bed) - this.bed) / 1.25,
          Math.abs(this.axes.Z.position - 36) / 12,
        );
    return preparation + Math.max(0, ready - this.prime) + (duration - this.elapsed) / this.rate;
  }
  get status() {
    return this.calibration
      ? 'Calibrating'
      : this.done
        ? 'Print finish'
        : !this.started
          ? 'Ready to print'
          : !this.printing
            ? 'Paused'
            : this.warming
              ? 'Heating'
              : this.approach
                ? 'Positioning'
                : this.prime < purge.duration
                  ? 'Purging'
                  : this.prime < purge.duration + purge.wipe
                    ? 'Wiping'
                    : this.prime < ready
                      ? 'Positioning'
                      : 'Printing';
  }
  setAms(enabled) {
    this.stop();
    const previous = this.profile;
    this.ams = enabled;
    this.updateTargets(previous);
    this.loaded = true;
    if (!enabled) this.lid.set(0);
    this.panel.home();
  }
  move(id, position) {
    if (this.printing || this.calibration) return;
    if (id === 'Y') this.overtravel = 0;
    const height = this.layers.length ? printPoint(this.layers.length + this.fraction).z : 0;
    this.axes[id].moveTo(id === 'Z' ? Math.max(position, height) : position);
  }
  jog(id, direction) {
    this.move(id, this.axes[id].position + direction * this.jogSize);
  }
  command(id, position) {
    this.move(id, position);
  }
  stop() {
    this.printing = false;
  }
  reset() {
    this.lid.set(0);
    this.calibration = 0;
    this.park();
    this.panel.home();
  }
  park() {
    this.stop();
    this.overtravel = 0;
    for (const axis of Object.values(this.axes)) axis.moveTo(axis.spec.initial);
  }
  clear() {
    this.plateLift = 0;
    this.releasePlate();
    this.clearJob();
    this.reset();
  }
  clearJob() {
    this.layers = [];
    // Preserve the original four slot indices for older saved jobs.
    this.palette = defaultFilaments(this.spec).slice(0, this.spec.ams.slots.length);
    this.lastFilament = null;
    this.lastIndex = this.partialIndex = 0;
    this.purgeFilament = null;
    this.started = false;
    this.origin = null;
    this.approach = this.prime = this.elapsed = this.fraction = 0;
    this.hotend = this.heatbed = 0;
  }
  followPath() {
    const { X, Y, Z } = this.axes;
    if (this.prime < ready) {
      // Service travel extends behind the plate. Position and warm up
      // concurrently, wipe across the roller, then raise Z for the first lap.
      const { x, y, z, time } = this.origin;
      const f = 1 - this.approach / time;
      const wipe = clamp((this.prime - purge.duration) / purge.wipe, 0, 1);
      const travel = clamp((this.prime - purge.duration - purge.wipe) / transfer, 0, 1);
      const first = printPoint(0);
      X.moveTo(mix(mix(x, 128 + purge.x, f * 5), 128 + first.x, travel * 2) + 31 * Math.sin(wipe * Math.PI));
      const gantry = mix(mix(y, 143 - purge.z, f * 5), 128 + first.y, travel * 2);
      Y.moveTo(gantry);
      this.overtravel = Math.max(0, gantry - 256);
      Z.moveTo(mix(mix(z, 36, f), first.z, travel));
      return;
    }
    const p = printPoint(this.layers.length + this.fraction);
    this.overtravel = 0;
    X.moveTo(128 + p.x);
    Y.moveTo(128 + p.y);
    Z.moveTo(p.z);
  }
  toggle() {
    if (this.done || this.calibration) return;
    if (this.printing) return this.stop();
    if (this.occupied) return this.panel.notice('Move print off plate');
    if (!this.loaded) {
      this.panel.notice('Load filament first');
      return;
    }
    // Keep manual preheating settings from the panel.
    if (this.hotend < 170) this.hotend = this.profile.hotend;
    if (!this.started) {
      this.heatbed = this.heatbed || this.profile.bed;
      const { X, Y, Z } = this.axes;
      this.approach = Math.max(1.5, Math.abs(Z.position - 36) / 12);
      this.origin = { x: X.position, y: Y.position, z: Z.position, time: this.approach };
      this.started = true;
      this.purgeSlot = this.feed;
      this.purgeAms = this.ams;
    }
    this.panel.wake();
    if (this.panel.inserted) this.panel.cached = true;
    this.printing = true;
    this.followPath();
  }
  extrude(length, slot = this.feed, ams = this.ams) {
    this.reelTravel[ams ? slot : this.spec.ams.slots.length] += length;
  }
  advance(dt) {
    if (this.liftingPlate) this.liftPlate(this.plateLift+Math.min(dt,.05)*100);
    else if (!this.holdingPlate) this.plateLift = Math.max(0, this.plateLift-dt*640);
    this.parts.advance(this, dt);
    this.lid.advance(dt);
    if (this.printing || this.calibration) this.panel.wake();
    const seconds = dt * this.timeScale;
    this.fanAngle = (this.fanAngle + seconds * this.fan * 0.15) % tau;
    const warm = Math.max(this.warming, this.approach);
    this.nozzle = towards(
      this.nozzle,
      Math.max(ambient, this.hotend),
      seconds * (this.hotend > this.nozzle ? 5 : 1.6),
    );
    this.bed = towards(
      this.bed,
      Math.max(ambient, this.heatbed),
      seconds * (this.heatbed > this.bed ? 1.25 : 0.45),
    );
    for (const p of this.waste) if (!p.resting) fall(p, seconds);
    if (this.calibration) {
      this.calibration = Math.max(0, this.calibration - seconds);
      if (!this.calibration) {
        this.park();
        this.panel.notice('Calibration complete');
      } else {
        this.axes.X.moveTo(128 + 110 * Math.sin(this.calibration * 1.4));
        this.axes.Y.moveTo(128 + 110 * Math.cos(this.calibration * 0.5));
        this.axes.Z.moveTo(3 + Math.abs(18 * Math.sin(this.calibration * 0.12)));
      }
      return;
    }
    if (!this.printing) return;
    this.approach = Math.max(0, this.approach - seconds);
    this.hours += Math.min(seconds, warm + ready - this.prime + (duration - this.elapsed) / this.rate) / 3600;
    let left = Math.max(0, seconds - warm);
    if (this.prime < ready) {
      if (!this.prime) {
        this.purgeAms = this.ams;
        this.purgeSlot = this.feed;
        this.purgeFilament = this.filament;
      }
      const next = Math.min(ready, this.prime + left);
      const amount = Math.min(next, purge.duration) - this.prime;
      if (amount > 0) this.extrude(4 * amount, this.purgeSlot, this.purgeAms);
      if (this.prime < purge.duration && next >= purge.duration) {
        const p = releaseWaste(this.purgeSlot, this.waste.length);
        p.filament = this.purgeFilament;
        fall(p, left - (purge.duration - this.prime));
        this.waste.push(p);
      }
      left -= next - this.prime;
      this.prime = next;
    }
    const start = this.layers.length;
    this.elapsed = Math.min(duration, this.elapsed + Math.max(0, left) * this.rate);
    if (left > 0) {
      const index = this.depositionIndex();
      // Finish the fractional segment in its original material.
      if (this.fraction && times[start + 1] <= this.elapsed) this.layers.push(this.partialIndex);
      if (!this.fraction || this.layers.length > start) this.partialIndex = index;
      while (!this.done && times[this.layers.length + 1] <= this.elapsed) this.layers.push(index);
    }
    const n = this.layers.length;
    this.fraction =
      this.done || this.elapsed - times[n] < 1e-10 ? 0 : (this.elapsed - times[n]) / (times[n + 1] - times[n]);
    // Extruded bead volume divided by 1.75 mm filament cross-section.
    this.extrude(
      ((distances[n] - distances[start]) * layerHeight * this.nozzleSize * 1.05) / (Math.PI * 0.875 ** 2),
    );
    this.followPath();
    if (this.done) {
      this.park();
      this.hotend = this.heatbed = this.fan = 0;
    }
  }
  snapshot() {
    return {
      version: 3,
      ams: this.ams,
      lid: this.lid.target,
      slot: this.slot,
      jog: this.jogSize,
      position: Object.values(this.axes).map(axis => axis.position),
      filaments: this.filaments.slice(),
      palette: this.palette.slice(),
      partialIndex: this.partialIndex,
      layers: this.layers.slice(),
      prime: this.prime,
      approach: this.approach,
      origin: this.origin,
      started: this.started,
      elapsed: this.elapsed,
      overtravel: this.overtravel,
      purgeSlot: this.purgeSlot,
      purgeFilament: this.purgeFilament,
      purgeAms: this.purgeAms,
      waste: this.waste,
      parts: this.parts.items.map(({ id, position, rotation, velocity, spin, stock }) =>
        ({ id, position, rotation, velocity, spin, palette:stock.palette, runs:stock.runs })),
      nextId: this.parts.nextId,
      reelTravel: this.reelTravel,
      settings: this.panel.snapshot(),
      timeScale: this.timeScale,
      hours: this.hours,
    };
  }
  restore(saved) {
    if (
      !saved ||
      !Number.isInteger(saved.slot) ||
      !this.spec.ams.slots[saved.slot]
    )
      return;
    if (saved.version === 3) {
      const validIndex = i => Number.isInteger(i) && i >= 0 && i < saved.palette.length;
      if (!Array.isArray(saved.filaments) || saved.filaments.length !== this.filaments.length ||
          !saved.filaments.every(validFilament) || !Array.isArray(saved.palette) ||
          !saved.palette.every(validFilament) || !validIndex(saved.partialIndex) ||
          !Array.isArray(saved.layers) || saved.layers.length > segments || !saved.layers.every(validIndex) ||
          (saved.purgeFilament && !validFilament(saved.purgeFilament))) return;
      this.filaments = saved.filaments;
      this.palette = saved.palette;
      this.partialIndex = saved.partialIndex;
    } else if (typeof saved.layers !== 'string' || saved.layers.length > segments || /[^0-3]/.test(saved.layers)) {
      return;
    }
    this.slot = saved.slot;
    if ([0.1, 1, 10].includes(saved.jog)) this.jogSize = saved.jog;
    this.lid.set(saved.lid);
    this.setAms(saved.ams !== false);
    if (saved.version === 2 || saved.version === 3) {
      if (
        !Array.isArray(saved.waste) ||
        !Array.isArray(saved.reelTravel) ||
        saved.reelTravel.length !== this.filaments.length ||
        !saved.waste.every(p => p && (p.filament ? validFilament(p.filament) : this.palette[p.slot])) ||
        (saved.prime > 0 && saved.prime < purge.duration && !this.spec.ams.slots[saved.purgeSlot]) ||
        !saved.settings ||
        ![saved.approach, saved.elapsed, saved.prime, saved.hours, ...saved.reelTravel].every(
          Number.isFinite,
        ) ||
        (saved.started && saved.prime < ready && !saved.origin)
      )
        return;
      this.layers = Array.from(saved.layers, Number);
      if (saved.version === 2) this.partialIndex = this.feed;
      this.started = !!saved.started;
      this.origin = saved.origin;
      this.approach = saved.approach;
      this.prime = clamp(saved.prime, 0, ready);
      const n = this.layers.length;
      this.elapsed = clamp(saved.elapsed, times[n], times[n + 1] ?? duration);
      this.fraction =
        this.done || this.elapsed - times[n] < 1e-10
          ? 0
          : (this.elapsed - times[n]) / (times[n + 1] - times[n]);
      this.purgeSlot = saved.purgeSlot;
      this.purgeFilament = saved.purgeFilament ?? this.palette[this.purgeSlot];
      this.purgeAms = saved.purgeAms;
      this.waste = saved.waste;
      this.reelTravel = saved.reelTravel;
      this.hours = saved.hours;
      this.panel.restore(saved.settings);
      if (timeScales.includes(saved.timeScale)) this.timeScale = saved.timeScale;
    } else if (saved.layers.length && saved.layers.length <= segments / 24) {
      // Preserve progress and colour bands from the 36-turn preview.
      this.layers = Array.from({ length: saved.layers.length * 24 }, (_, i) =>
        Number(saved.layers[Math.floor(i / 24)]),
      );
      this.elapsed = times[this.layers.length];
      this.prime = ready;
      this.started = true;
      if (!this.done) this.hotend = 220;
    }
    this.spec.axes.forEach(({ id }, i) => this.move(id, saved.position?.[i]));
    this.overtravel = saved.overtravel || 0;
    for (const part of saved.parts ?? []) {
      const { palette, runs, id, position, rotation, velocity, spin } = part;
      if (!Array.isArray(palette) || !palette.every(validFilament) || !Array.isArray(runs) ||
          !runs.every(([index,n]) => palette[index] && Number.isInteger(n) && n > 0) ||
          runs.reduce((total,[,n]) => total+n,0) !== segments ||
          ![id,...position,...velocity,...Object.values(rotation),...Object.values(spin)].every(Number.isFinite)) continue;
      this.parts.add({ id, position, rotation, velocity, spin, stock:printedVase(palette,runs) });
    }
    if (Number.isInteger(saved.nextId)) this.parts.nextId = Math.max(this.parts.nextId, saved.nextId);
  }
}
