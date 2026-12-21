import { LooseParts } from '../../../engine/physics/parts.js';
import { Actuator, Axis, clamp, tau } from '../../../engine/mechanics/mechanics.js';
import { purge, releaseWaste, advanceWaste, moveCurl } from '../../../engine/processes/printing/purge.js';
import { PrinterPanel } from '../ui/panel.js';
import { drawStrand, manualFeedRate, newStrand, nozzlePoint, relaxStrand, restoreStrand } from '../../../engine/processes/printing/extrusion.js';
import { bedOrigin, sheetOrigin, plateBoxes, printerSupports } from './supports.js';
import { defaultFilaments, feedStep, filamentTypes, hexColour, minExtrusionTemp, validFilament } from '../../../engine/processes/printing/filament.js';
import { PrintRun, prepareReels, releasedPrint } from '../../../engine/processes/printing/print-run.js';
import { vaseName } from './print-samples.js';
import { feedEdit, plateEdit, wasteEdit } from './undo.js';

// Legacy tab snapshots contain turns of the old preview instead of a
// G-code cursor. Allow these jobs to finish or be taken off the bed.
import { around, layerHeight, segments, speeds, timeScales, turns } from '../../../engine/processes/printing/print-profile.js';
export { around, clock, turns, segments, timeScales } from '../../../engine/processes/printing/print-profile.js';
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
// Total seconds of the fixed legacy path. The LCD can show this before
// the worker returns without sampling all 82,944 segments on page load.
export const duration = 1166.3389150086643;
let timing;
function legacyTiming() {
  if (timing) return timing;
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
  timing = { times, distances };
  return timing;
}
export const releaseLift = 32;
// The back of the spring sheet stays seated. At the vase, use the
// displacement and tangent of the sheet's parabolic bend.
export const plateRise = (lift, z) => lift * ((z+128)/265)**2;
export const plateAngle = (lift,z=0) => -Math.atan(2*lift*(128+z)/(265*265));

function printedVase(palette, runs, end = segments) {
  const height = printPoint(end).z;
  const bands = Array.from({ length: 8 }, (_,i) => {
    const phase = (i+.5)/8 * end/segments;
    return 42 + 10*Math.sin(phase*tau);
  });
  const types = runs.map(([index]) => filamentTypes[palette[index].material].name);
  return { spec: { length:104, width:104, height, material:[...new Set(types)].join(' / ') },
    bands, palette, runs, end };
}

const ambient = 25;
const coolingRate = 1.6;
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
    this.travel = new Map();
    this.powered = true;
    this.coverOff = this.sheetOff = false;
    this.coverTravel = this.sheetTravel = this.hotFanAngle = 0;
    this.filaments = defaultFilaments(spec);
    this.ams = true;
    this._slot = 3;
    this.jogSize = 10;
    this.timeScale = 1;
    this.waste = [];
    this.strands = [];
    this.reelTravel = this.filaments.map(() => 0);
    this.nozzle = this.bed = ambient;
    this.hours = this.fanAngle = 0;
    this.panel = new PrinterPanel(this);
    this.cancelJob();
  }
  get busy() {
    return (
      this.coverMoving || this.sheetMoving || this.printing || !!this.feeding ||
      this.strands.some(s => s.falling || s.cold < s.landed) ||
      this.parts.active || this.travel.size > 0 || this.liftingPlate || this.plateLift > 0 ||
      (this.coverOff ? this.powered && this.nozzle > 50 : this.fan > 0) ||
      this.lid.moving ||
      this.calibration > 0 ||
      this.nozzle !== Math.max(ambient, this.hotend) ||
      this.bed !== Math.max(ambient, this.heatbed) ||
      this.waste.some(p => !p.resting && p !== this.heldCurl)
    );
  }
  get coverMoving() { return this.coverTravel !== Number(this.coverOff); }
  get sheetMoving() { return this.sheetTravel !== Number(this.sheetOff); }
  get motionLocked() {
    return !this.powered || this.coverOff || this.coverMoving || this.sheetMoving || this.printing || !!this.calibration;
  }
  get hardwareError() {
    if (!this.powered) return 'Power off';
    if (this.coverMoving) return this.coverOff ? 'Removing cover' : 'Seating cover';
    if (this.coverOff) return 'Refit front cover';
    if (this.sheetMoving) return this.sheetOff ? 'Removing plate' : 'Seating plate';
    if (this.sheetOff) return 'Fit build plate';
    return '';
  }
  switchPower() {
    this.lastEdit = null;
    this.powered = !this.powered;
    this.panel.home();
    if (this.powered) {
      if (this.recovery && !this.hardwareError) {
        this.panel.confirm('Power loss · Resume?', () => { if (this.recovery) this.toggle(); });
      }
      return;
    }
    if (this.recovery?.restored) this.recovery.restored = false;
    if (this.started && !this.done && !this.recovery) {
      this.recovery = { hotend:this.hotend, heatbed:this.heatbed, fan:this.fan };
    }
    this.stop();
    this.releaseStrand();
    this.calibration = this.hotend = this.heatbed = this.fan = 0;
    this.travel.clear();
    this.lamp = false;
    this.panel.asleep = true;
  }
  toggleCover() {
    this.coverOff = !this.coverOff;
    if (!this.coverOff) {
      if (this.powered) this.panel.home();
      return;
    }
    this.stop();
    this.releaseStrand();
    this.travel.clear();
    this.calibration = 0;
    if (this.powered) {
      this.panel.home();
      this.panel.notice('Front cover off');
    }
  }
  get sheetError() {
    if (this.sheetMoving) return this.sheetOff ? 'Removing plate' : 'Seating plate';
    if (this.feeding || this.calibration || this.plateLift || this.travel.size) return 'Printer busy';
    if (this.started && !this.done) return 'Finish or clear job';
    if (this.occupied) return 'Move loose parts';
    const height = this.run?.height ?? (this.done ? printPoint(segments).z : 0);
    if (this.axes.Z.position < height+8) return 'Lower bed to Z ≥ '+Math.ceil(height+8)+' mm';
    if (this.sheetOff && this.parts.items.some(p => this.parts.intersectsBox(p,bedOrigin(this),[261,18,261],.1)))
      return 'Clear heatbed';
    if (this.parts.items.some(p => this.parts.intersectsBox(p,[0,152,380],[260,304,280],.1)))
      return 'Clear front bench';
    return '';
  }
  toggleSheet() {
    if (this.sheetError) return;
    this.lastEdit = null;
    this.releaseStrand();
    this.sheetOff = !this.sheetOff;
  }
  get done() {
    return this.run ? this.run.index === this.plan.count : this.layers.length === segments;
  }
  get hasDeposit() {
    return this.run ? this.run.index + Math.ceil(this.fraction) >= this.plan.firstEnd :
      this.layers.length + this.fraction > 0;
  }
  get canFlex() {
    return !this.sheetMoving && (this.done || !this.motionLocked) && this.started &&
      !this.printing && !this.feeding && !this.calibration && this.hasDeposit;
  }
  get progress() {
    return this.run ? clamp(this.elapsed/this.plan.duration,0,1) : this.layers.length / segments;
  }
  get layer() {
    return this.run ? this.run.layer : Math.min(turns, Math.ceil(this.layers.length / around));
  }
  get totalLayers() {
    return this.plan?.layers ?? turns;
  }
  get fileName() {
    return this.plan?.name ?? vaseName;
  }
  get printDuration() {
    return this.plan?.duration ?? duration;
  }
  get needsAms() {
    return this.plan?.filaments.length > 1 && !this.ams;
  }
  selectPrint(plan) {
    if (this.started || this.calibration) return;
    this.lastEdit = null;
    const initial = !this.plan && plan?.sample === 'vase';
    if (plan?.filaments.length > 1 && !this.ams) this.setAms(true);
    if (plan?.sample === 'vase') this.vasePlan = plan;
    this.plan = plan;
    this.bank = null;
    // The vase takes the user's selected reel, including the external one.
    this.banks = plan && plan.sample !== 'vase' ? prepareReels(this,plan) : null;
    if (initial) {
      this.run = new PrintRun(this,plan);
      if (this.pendingVase) {
        const saved = this.pendingVase;
        this.pendingVase = null;
        this.restore(saved);
      }
      return;
    }
    this.cancelJob();
    this.panel.cached = false;
  }
  // Test the whole rotated piece against the spring sheet and its pull tab.
  // Allow 0.1 mm for solver separation and the raised lettering. A piece
  // suspended over the sheet blocks printing, but must survive Clear plate.
  onPlate(part, clearance = 0) {
    const [x,y,z] = sheetOrigin(this);
    return plateBoxes.some(([u,v,w,b,h,d]) =>
      this.parts.intersectsBox(part,[x+u,y+v+clearance/2,z+w],[b,h+clearance,d],.1));
  }
  get occupied() {
    return this.parts.items.some(part => (!part.body && !this.parts.failed) || this.onPlate(part,256));
  }
  get canClearPlate() {
    return !this.printing && !this.feeding && !this.sheetMoving &&
      (this.started || this.strands.some(s => s.landed) || this.parts.items.some(part => this.onPlate(part)));
  }
  limitBedTravel(distance, rising) {
    const gap = .15, [,bed] = bedOrigin(this);
    for (const part of this.parts.items) {
      if (!part.body) continue;
      const { length,width,height } = part.stock.spec;
      const radius = Math.hypot(length/2,width/2,part.stock.path?.piece.top ?? height);
      const y = part.position[1], reach = y+radius+distance+gap;
      if (rising) {
        if (reach < 316 || !this.onPlate(part,1)) continue;
      } else if (y > bed-1 || reach < bed-30) continue;
      const allowed = this.parts.verticalClearance(part,distance+gap,rising);
      if (allowed < distance+gap) distance = Math.max(0,allowed-gap);
    }
    return distance;
  }
  liftPlate(lift) {
    if (!this.canFlex) return;
    // A paused nozzle is still touching the last bead. Make room before
    // bending the sheet, keeping the cursor intact for a shallow flex.
    if (!this.done && lift > 0 && !this.plateLift) this.park();
    this.plateLift = clamp(lift,0,releaseLift);
    this.holdingPlate = true;
    if (this.plateLift < releaseLift) return;
    const first = this.parts.items.length;
    if (this.run) {
      for (const stock of releasedPrint(this.run.deposited(this.fraction))) {
        const part = stock.path;
        if (this.plan === this.vasePlan) stock.vase = this.run.cursor(this.fraction);
        const position = sheetOrigin(this);
        position[0] += part.x;
        position[1] += plateRise(releaseLift,part.z);
        position[2] += part.z;
        const half = plateAngle(releaseLift,part.z)/2;
        this.parts.create(stock,position,{ x:Math.sin(half), y:0, z:0, w:Math.cos(half) },0,true);
      }
      return this.finishRelease(first);
    }
    const runs = [];
    const end = this.layers.length + this.fraction;
    for (let i = 0; i < end; i++) {
      const index = this.layers[i] ?? this.partialIndex;
      if (runs.at(-1)?.[0] === index) runs.at(-1)[1]++;
      else runs.push([index,1]);
    }
    const position = sheetOrigin(this);
    position[1] += plateRise(releaseLift,0);
    const half = plateAngle(releaseLift)/2;
    this.parts.create(printedVase(this.palette, runs, end), position, { x:Math.sin(half), y:0, z:0, w:Math.cos(half) });
    this.finishRelease(first);
  }
  finishRelease(first) {
    const edit = plateEdit(this, [], this.parts.items.slice(first));
    // Clear only the deposition path. Parking here would move the bed
    // under a newly released print if it had been jogged after finishing.
    this.clearJob();
    this.releasePlate();
    this.lastEdit = edit;
  }
  releasePlate() { this.holdingPlate = this.liftingPlate = false; }
  get feed() {
    return this.ams ? this.slot : 0;
  }
  get slotReason() {
    return this.banks && this.started ? 'The sliced file selects the slot during this job' : '';
  }
  get slot() {
    return this._slot;
  }
  set slot(index) {
    if (this.slotReason) return;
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
  // The same heater limits apply to the LCD, file commands and recovery.
  get hotend() { return this._hotend; }
  set hotend(value) { this._hotend = this.powered ? clamp(value,0,300) : 0; }
  get heatbed() { return this._heatbed; }
  set heatbed(value) { this._heatbed = this.powered ? clamp(value,0,100) : 0; }
  get nozzleTarget() {
    if (this.hotend >= minExtrusionTemp) return this.hotend;
    return (this.banks && this.plan.hotend) || this.profile.hotend;
  }
  get bedTarget() {
    if (this.heatbed) return this.heatbed;
    return this.banks || this.filament.material === 'pla' ? this.plan?.heatbed ?? this.profile.bed : this.profile.bed;
  }
  updateTargets(previous) {
    if (this.powered && previous !== this.profile && this.started && !this.done) {
      this.hotend = this.profile.hotend;
      this.heatbed = this.profile.bed;
    }
  }
  setMaterial(material) {
    if (typeof material !== 'string' || !Object.hasOwn(filamentTypes, material) || (!this.filament.label && material === this.filament.material)) return;
    const previous = this.profile;
    this.filaments[this.reel] = { colours:this.filament.colours, material };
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
      const index = this.palette.findIndex(p => p.material === f.material && p.label === f.label &&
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
    if (this.banks && this.prime >= ready && !this.reheating) return 0;
    return Math.max(0, (this.hotend - this.nozzle) / 5, (this.heatbed - this.bed) / 1.25);
  }
  get remaining() {
    const preparation = this.started
      ? Math.max(this.warming, this.approach)
      : Math.max(
          0,
          (this.nozzleTarget - this.nozzle) / 5,
          (this.bedTarget - this.bed) / 1.25,
          Math.abs(this.axes.Z.position - 36) / 12,
        );
    return preparation + Math.max(0, ready - this.prime) + (this.printDuration - this.elapsed) / this.rate;
  }
  get status() {
    if (this.hardwareError) return this.hardwareError;
    if (this.recovery && !this.recovery.restored) return 'Power loss · Paused';
    if (this.feeding) return this.feeding.direction > 0 ? 'Extruding' : 'Retracting';
    if (this.calibration) return 'Calibrating';
    if (this.done) return 'Print finish';
    if (!this.started) return 'Ready to print';
    if (!this.printing) return 'Paused';
    if (this.warming) return 'Heating';
    if (this.approach) return 'Positioning';
    if (this.prime < purge.duration || this.run?.purgeFraction(this.fraction) > 0) return 'Purging';
    if (this.prime < purge.duration + purge.wipe) return 'Wiping';
    return this.prime < ready ? 'Positioning' : 'Printing';
  }
  setAms(enabled) {
    this.lastEdit = null;
    this.stop();
    this.releaseStrand();
    const previous = this.profile;
    this.ams = enabled;
    this.updateTargets(previous);
    this.loaded = true;
    if (!enabled) this.lid.set(0);
    this.panel.home();
  }
  move(id, position, jog = false) {
    if (this.motionLocked) return;
    const height = this.run?.height ?? (this.layers.length ? printPoint(this.layers.length + this.fraction).z : 0);
    const axis = this.axes[id];
    const target = axis.ticksAt(id === 'Z' ? Math.max(position, height) : position)*axis.quantum;
    if (!this.feeding && (target !== axis.position || (id === 'Y' && this.overtravel))) this.releaseStrand(true);
    // A button jog should not look like a sharp pull, even if the
    // filament has just stopped feeding and the bead is still warm.
    const tail = this.strands.at(-1);
    const feedingJog = jog && (!!this.feeding || (tail && tail.cold < tail.landed));
    if (!feedingJog && (!this.parts.items.length || this.parts.failed)) {
      this.travel.delete(axis);
      if (id === 'Y') this.overtravel = 0;
      axis.moveTo(target);
      return;
    }
    this.travel.set(axis,{ target, speed:this.travel.get(axis)?.speed ?? 0, feedingJog });
  }
  // With loose parts present, even a typed coordinate must sweep through
  // the intervening space. Accelerate and brake below gravity so a descending
  // plate keeps its load and a rising one doesn't throw it at the stop.
  advanceTravel(dt) {
    for (const [axis,move] of this.travel) {
      const id = axis.spec.id;
      const start = axis.position + (id === 'Y' ? this.overtravel : 0);
      const acceleration = 2000, limit = move.feedingJog ? 55 : id === 'Z' ? 120 : 200;
      if (id === 'Z' && move.target !== start) {
        const lookahead = Math.min(Math.abs(start-move.target),limit**2/(2*acceleration)+limit*dt);
        const rising = move.target < start;
        const allowed = this.limitBedTravel(lookahead,rising);
        if (allowed < lookahead) {
          move.target = axis.ticksAt(start+(rising ? -allowed : allowed))*axis.quantum;
          if (this.panel.state?.message !== 'Z blocked by part') this.panel.notice('Z blocked by part');
        }
      }
      const distance = move.target-start;
      const dv = acceleration*dt;
      const speed = Math.min(limit, Math.sqrt(2*acceleration*Math.abs(distance)+dv*dv/4)-dv/2);
      move.speed = towards(move.speed, Math.sign(distance)*speed, dv);
      let end = start+move.speed*dt;
      if ((move.target-end)*Math.sign(distance) < axis.quantum) end = move.target;
      if (!this.feeding && move.feedingJog && end !== start) this.releaseStrand(true);
      axis.moveTo(end);
      if (id === 'Y') this.overtravel = Math.max(0,end-256);
      if (end === move.target) this.travel.delete(axis);
    }
  }
  jog(id, direction) {
    const axis = this.axes[id];
    this.move(id, (this.travel.get(axis)?.target ?? axis.position) + direction * this.jogSize, true);
  }
  command(id, position) {
    this.move(id, position);
  }
  stop() {
    this.printing = false;
    this.feeding = null;
  }
  reset() {
    this.lid.set(0);
    this.calibration = 0;
    this.park();
    this.panel.home();
  }
  park() {
    this.stop();
    this.releaseStrand();
    const tall = this.run?.height > 150;
    const targets = tall ? { X:0, Y:256, Z:this.run.height + 40 } : {};
    for (const axis of Object.values(this.axes)) {
      const id = axis.spec.id;
      this.move(id,targets[id] ?? axis.spec.initial);
    }
  }
  get undoReason() {
    if (this.printing) return 'Cannot rewind an active print';
    if (this.feeding) return 'Finish feeding first';
    if (this.calibration) return 'Finish calibration first';
    if (this.reading) return 'Reading toolpaths';
    if (this.parts.grip || this.heldCurl || this.holdingPlate) return 'Release the held object';
    if (this.travel.size || this.sheetMoving || this.coverMoving || this.plateLift || this.liftingPlate)
      return 'Wait for motion to stop';
    return this.lastEdit?.reason(this) ?? 'No material change available to undo';
  }
  get canUndo() { return !this.undoReason; }
  undo() {
    if (!this.canUndo) return false;
    this.lastEdit.restore(this);
    this.lastEdit = null;
    // A jog may have moved the nozzle since this strand was removed.
    const tip = this.strands.at(-1)?.tip;
    if (tip) {
      const {x,y,z} = nozzlePoint(this);
      if (tip.x !== x || tip.y !== y || tip.z !== z) this.releaseStrand();
    }
    return true;
  }
  clear() {
    const parts = this.parts.items.filter(part => this.onPlate(part));
    if (!this.started && !parts.length && !this.strands.some(s => s.landed)) return;
    const edit = plateEdit(this, parts);
    this.strands = this.strands.filter(s => !s.landed);
    for (const part of parts) this.parts.remove(part);
    if (this.started) this.cancelJob();
    this.lastEdit = edit;
  }
  wakeAbove(curl) {
    // Pulling a lower curl out can leave others unsupported.
    for (const p of this.waste) if (p.y > curl.y) {
      p.resting = false;
      p.quiet = 0;
    }
  }
  grabCurl(curl) {
    if (this.heldCurl || !this.waste.includes(curl)) return false;
    this.heldCurl = curl;
    curl.vx = curl.vy = curl.vz = curl.quiet = 0;
    curl.resting = false;
    this.wakeAbove(curl);
    return true;
  }
  moveCurl(x,y,z) {
    if (this.heldCurl) moveCurl(this.waste,this.heldCurl,x,y,z);
  }
  dropCurl() {
    if (!this.heldCurl) return;
    this.wakeAbove(this.heldCurl);
    this.heldCurl = null;
  }
  removeCurl(curl) {
    if (!this.waste.includes(curl)) return;
    if (this.heldCurl === curl) this.heldCurl = null;
    this.waste = this.waste.filter(p => p !== curl);
    this.wakeAbove(curl);
  }
  clearWaste() {
    if (this.feeding) return;
    if (!this.waste.length && !this.strands.length) return;
    this.lastEdit = this.printing ? null : wasteEdit(this);
    this.heldCurl = null;
    this.waste = [];
    this.strands = [];
  }
  cancelJob() {
    this.plateLift = 0;
    this.releasePlate();
    this.clearJob();
    this.reset();
  }
  clearJob() {
    this.lastEdit = null;
    this.recovery = null;
    this.reheating = false;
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
    this.run = this.plan && new PrintRun(this,this.plan);
    if (this.run) {
      this.run.select(this,this.run.tool);
      this.fan = 0;
    }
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
      const first = this.run?.point(0) ?? printPoint(0);
      X.moveTo(mix(mix(x, 128 + purge.x, f * 5), 128 + first.x, travel * 2) + 31 * Math.sin(wipe * Math.PI));
      const gantry = mix(mix(y, 143 - purge.z, f * 5), 128 + first.y, travel * 2);
      Y.moveTo(gantry);
      this.overtravel = Math.max(0, gantry - 256);
      Z.moveTo(mix(mix(z, 36, f), first.z, travel));
      return;
    }
    const p = this.run?.point(this.fraction) ?? printPoint(this.layers.length + this.fraction);
    this.overtravel = clamp(p.y - 128,0,23);
    X.moveTo(128 + p.x);
    Y.moveTo(128 + p.y);
    Z.moveTo(p.z);
  }
  toggle() {
    if (!this.powered) return;
    if (this.hardwareError) return this.panel.notice(this.hardwareError);
    if (this.feeding) return this.panel.notice('Feeding in progress');
    if (this.done || this.calibration || this.reading || this.holdingPlate || this.liftingPlate || this.plateLift) return;
    if (!this.plan && !this.started && this.panel.loadSample) return this.panel.loadSample('vase');
    if (this.printing) return this.stop();
    if (this.needsAms) return this.panel.notice('Connect AMS first');
    if (this.occupied) return this.panel.notice('Move print off plate');
    if (!this.loaded) {
      this.panel.notice('Load filament first');
      return;
    }
    this.lastEdit = null;
    this.releaseStrand();
    this.travel.clear();
    // Keep manual preheating settings from the panel.
    if (this.run) this.run.select(this,this.run.tool);
    this.hotend = this.nozzleTarget;
    if (this.recovery) {
      this.hotend = this.recovery.hotend || this.hotend;
      this.heatbed = this.recovery.heatbed;
      this.fan = this.recovery.fan;
      this.recovery = null;
      this.reheating = true;
      this.panel.home();
    }
    if (!this.started) {
      this.heatbed = this.bedTarget;
      if (this.plan) this.fan = this.plan.fan;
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
  get feedError() {
    if (this.hardwareError) return this.hardwareError;
    if (this.printing) return 'Pause before feeding';
    if (this.feeding) return 'Feeding in progress';
    if (this.calibration || this.plateLift || this.liftingPlate) return 'Printer busy';
    if (!this.loaded) return 'Load filament first';
    if (this.nozzle < minExtrusionTemp) return 'Heat nozzle to ' + minExtrusionTemp + '°C';
    return '';
  }
  // On release only the hanging portion drops. The laid track stays
  // in plate coordinates, independent of later moves of the head.
  releaseStrand(moving = false) {
    const s = this.strands.at(-1);
    if (s && !s.resting && !s.falling) {
      s.falling = true;
      s.moving = moving;
    }
  }
  jogExtruder(direction = 1) {
    if (this.feedError || ![1,-1].includes(direction)) return;
    this.lastEdit = feedEdit(this);
    const prev = this.strands.at(-1);
    const diameter = this.nozzleSize * 1.15; // approximate swell at the die
    if (prev && (direction < 0 || prev.filament !== this.filament || prev.diameter !== diameter ||
        prev.landed)) this.releaseStrand();
    this.feeding = { direction, diameter, remaining:feedStep, filament:this.filament,
      slot:this.feed, ams:this.ams, tip:nozzlePoint(this) };
    this.panel.wake();
  }
  advanceFeed(seconds) {
    const job = this.feeding;
    for (const s of this.strands) {
      if (s.falling || (s.cold < s.landed && (s.resting || !job)))
        relaxStrand(s,seconds,s.moving && nozzlePoint(this));
    }
    if (!job || !seconds) return;
    // A time-lapse frame can span the entire cooling interval.
    const warm = this.hotend >= minExtrusionTemp ? seconds :
      clamp((this.nozzle-minExtrusionTemp)/coolingRate, 0, seconds);
    const amount = Math.min(job.remaining, manualFeedRate*warm);
    if (warm < seconds) this.feeding = null;
    if (!amount) return;
    this.extrude(job.direction*amount, job.slot, job.ams);
    if (job.direction > 0) {
      let s = this.strands.at(-1);
      if (!s || s.falling || s.resting) {
        s = newStrand(job,this.strands.length*2.4);
        this.strands.push(s);
      }
      // Conserve volume as the drive pushes stock through the smaller orifice.
      const duration = amount/manualFeedRate;
      drawStrand(s,nozzlePoint(this),amount*(1.75/s.diameter)**2,duration,this);
      if (seconds > duration) relaxStrand(s,seconds-duration);
    }
    job.remaining -= amount;
    if (job.remaining < 1e-9) this.feeding = null;
  }
  advance(dt) {
    // Handling the hardware runs in real time, independently of print speed.
    this.coverTravel = towards(this.coverTravel, Number(this.coverOff), dt*1.85);
    this.sheetTravel = towards(this.sheetTravel, Number(this.sheetOff), dt*.85);
    if (!this.canFlex && (this.liftingPlate || this.holdingPlate)) this.releasePlate();
    if (this.liftingPlate) this.liftPlate(this.plateLift+Math.min(dt,.05)*100);
    else if (!this.holdingPlate) this.plateLift = Math.max(0, this.plateLift-dt*640);
    if (this.travel.size && (!this.parts.items.length || this.parts.failed)) {
      if (this.feeding || [...this.travel.values()].some(move => move.feedingJog)) this.advanceTravel(dt*this.timeScale);
      else for (const [axis,{ target }] of this.travel) this.move(axis.spec.id,target);
    }
    // Follow the spring sheet back to its relaxed pose before freeing
    // the pieces. Otherwise the different slopes turn neighbouring
    // support trees into projectiles at the instant of release.
    for (const part of this.parts.items) {
      if (!part.onSpring) continue;
      const z = part.stock.path.z, half = plateAngle(this.plateLift,z)/2;
      const [x,y,front] = sheetOrigin(this);
      this.parts.followSheet(part,[x+part.stock.path.x, y+plateRise(this.plateLift,z)+.04, front+z],
        {x:Math.sin(half),y:0,z:0,w:Math.cos(half)},this.plateLift === 0);
    }
    this.parts.advance(this, dt, this.travel.size ? seconds => this.advanceTravel(seconds) : null);
    this.lid.advance(dt);
    if (this.printing || this.calibration) this.panel.wake();
    const seconds = dt * this.timeScale;
    if (!this.coverOff && !this.coverMoving) this.fanAngle = (this.fanAngle + seconds * this.fan * 0.15) % tau;
    if (this.powered && this.nozzle > 50) this.hotFanAngle = (this.hotFanAngle + seconds*52) % tau;
    const warm = Math.max(this.warming, this.approach);
    if (this.feeding || this.strands.length) this.advanceFeed(seconds);
    this.nozzle = towards(
      this.nozzle,
      Math.max(ambient, this.hotend),
      seconds * (this.hotend > this.nozzle ? 5 : coolingRate),
    );
    this.bed = towards(
      this.bed,
      Math.max(ambient, this.heatbed),
      seconds * (this.heatbed > this.bed ? 1.25 : 0.45),
    );
    if (!this.printing) advanceWaste(this.waste,seconds,this.heldCurl);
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
    // Advance the pile up to each release instant. A single time-lapse
    // frame can include the initial purge and several tool changes.
    let wasteTime = seconds;
    const release = (slot, filament, remaining) => {
      advanceWaste(this.waste,wasteTime-remaining,this.heldCurl);
      this.waste.push(releaseWaste(slot,this.waste.at(-1)?.id ?? 0,filament));
      wasteTime = remaining;
    };
    if (this.reheating && seconds >= warm) this.reheating = false;
    this.approach = Math.max(0, this.approach - seconds);
    this.hours += Math.min(seconds, warm + ready - this.prime + (this.printDuration - this.elapsed) / this.rate) / 3600;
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
        release(this.purgeSlot,this.purgeFilament,left-(purge.duration-this.prime));
      }
      left -= next - this.prime;
      this.prime = next;
    }
    if (this.run) this.run.advance(this, Math.max(0,left)*this.rate, release);
    else this.advanceVase(left);
    advanceWaste(this.waste,wasteTime,this.heldCurl);
    this.followPath();
    if (this.done) {
      this.park();
      this.hotend = this.heatbed = this.fan = 0;
    }
  }
  advanceVase(left) {
    const { times, distances } = legacyTiming();
    const start = this.layers.length;
    this.elapsed = Math.min(times[segments], this.elapsed + Math.max(0, left) * this.rate);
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
  }
  snapshot() {
    if (this.pendingVase) return this.pendingVase;
    const local = this.run && this.plan !== this.vasePlan;
    return {
      version: 3,
      powered:this.powered, coverOff:this.coverOff, sheetOff:this.sheetOff,
      recovery:!local && this.recovery, reheating:!local && this.reheating,
      ams: this.ams,
      lid: this.lid.target,
      slot: this.slot,
      jog: this.jogSize,
      position: Object.values(this.axes).map(axis => axis.position),
      filaments: this.filaments.slice(),
      palette: this.palette.slice(),
      partialIndex: this.partialIndex,
      layers: this.layers.slice(),
      // Local files can be hundreds of MB. Never save a sliced cursor
      // without its path, or restore it as progress on the sample vase.
      vase: this.started && this.plan?.sample === 'vase' ? this.run.cursor(this.fraction) : undefined,
      prime: local ? 0 : this.prime,
      approach: local ? 0 : this.approach,
      origin: local ? null : this.origin,
      started: !local && this.started,
      elapsed: local ? 0 : this.elapsed,
      overtravel: local ? 0 : this.overtravel,
      purgeSlot: this.purgeSlot,
      purgeFilament: this.purgeFilament,
      purgeAms: this.purgeAms,
      waste: this.waste,
      strands: this.strands,
      parts: this.parts.items.filter(p => !p.stock.path || p.stock.vase).map(({ id, position, rotation, velocity, spin, stock }) =>
        ({ id, position, rotation, velocity, spin, palette:stock.path?.palette ?? stock.palette,
          runs:stock.runs, end:stock.end, vase:stock.vase })),
      nextId: this.parts.nextId,
      reelTravel: this.reelTravel,
      settings: { ...this.panel.snapshot(), ...(local && { hotend:0, heatbed:0, fan:0, cached:false }) },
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
    if (!this.vasePlan && (saved.vase || saved.parts?.some(p => p.vase))) {
      this.pendingVase = saved;
      return;
    }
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
        !saved.waste.every(p => p && (p.filament ? validFilament(p.filament) : this.palette[p.slot]) &&
          [p.x,p.y,p.z,p.vx,p.vy,p.vz,p.spin].every(Number.isFinite)) ||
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
      if (this.vasePlan) this.run = new PrintRun(this,this.vasePlan);
      if (saved.vase) {
        if (!this.run.seek(saved.vase)) return this.cancelJob();
        this.elapsed = clamp(saved.elapsed,0,this.plan.duration);
        this.fraction = saved.vase.fraction;
      } else if (this.layers.length || saved.elapsed > 0) {
        const { times } = legacyTiming();
        const n = this.layers.length;
        this.elapsed = clamp(saved.elapsed, times[n], times[n + 1] ?? times[segments]);
        this.fraction = this.done || this.elapsed - times[n] < 1e-10
          ? 0 : (this.elapsed - times[n]) / (times[n + 1] - times[n]);
      } else this.elapsed = this.fraction = 0;
      this.purgeSlot = saved.purgeSlot;
      this.purgeFilament = saved.purgeFilament ?? this.palette[this.purgeSlot];
      this.purgeAms = saved.purgeAms;
      this.waste = saved.waste.map((p,i) => {
        const curl = { ...releaseWaste(p.slot,i), ...p, filament:p.filament ?? this.palette[p.slot] };
        if (p.kind === 'purge') return curl;
        // Older tabs let resting curls overlap and kept their impact
        // velocities. Let those piles settle once under the new contacts.
        if (curl.resting) {
          curl.vx = curl.vy = curl.vz = 0;
          // The old trajectory often put every curl on the same line.
          curl.z += .5*Math.sin(i*2.4);
          curl.resting = false;
        }
        return curl;
      });
      this.reelTravel = saved.reelTravel;
      this.hours = saved.hours;
      this.panel.restore(saved.settings);
      if (timeScales.includes(saved.timeScale)) this.timeScale = saved.timeScale;
    } else if (saved.layers.length && saved.layers.length <= segments / 24) {
      // Preserve progress and colour bands from the 36-turn preview.
      this.layers = Array.from({ length: saved.layers.length * 24 }, (_, i) =>
        Number(saved.layers[Math.floor(i / 24)]),
      );
      this.elapsed = legacyTiming().times[this.layers.length];
      this.prime = ready;
      this.started = true;
      if (!this.done) this.hotend = 220;
    }
    this.spec.axes.forEach(({ id }, i) => this.move(id, saved.position?.[i]));
    this.powered = saved.powered !== false;
    this.coverOff = saved.coverOff === true;
    this.coverTravel = Number(this.coverOff);
    this.sheetOff = saved.sheetOff === true && (!this.started || this.done);
    this.sheetTravel = Number(this.sheetOff);
    if (this.started && saved.recovery && [saved.recovery.hotend,saved.recovery.heatbed,saved.recovery.fan].every(Number.isFinite))
      this.recovery = saved.recovery;
    this.reheating = !!saved.reheating;
    if (!this.powered) {
      this.hotend = this.heatbed = this.fan = 0;
      this.lamp = false;
      this.panel.asleep = true;
    }
    this.overtravel = saved.overtravel || 0;
    if (Array.isArray(saved.strands)) this.strands = saved.strands.map(s => restoreStrand(s,this)).filter(Boolean);
    for (const part of saved.parts ?? []) {
      const { palette, runs, id, position, rotation, velocity, spin, end = segments } = part;
      if (!Array.isArray(palette) || !palette.every(validFilament) ||
          ![id,...position,...velocity,...Object.values(rotation),...Object.values(spin)].every(Number.isFinite)) continue;
      if (part.vase) {
        const run = new PrintRun({palette},this.vasePlan);
        if (!run.seek(part.vase)) continue;
        const [stock] = releasedPrint(run.deposited(part.vase.fraction));
        if (stock) {
          stock.vase = part.vase;
          this.parts.add({id, position, rotation, velocity, spin, stock});
        }
        continue;
      }
      if (!Array.isArray(runs) ||
          !runs.every(([index,n]) => palette[index] && Number.isInteger(n) && n > 0) ||
          !(end > 0 && end <= segments) || runs.reduce((total,[,n]) => total+n,0) !== Math.ceil(end)) continue;
      this.parts.add({ id, position, rotation, velocity, spin, stock:printedVase(palette,runs,end) });
    }
    if (Number.isInteger(saved.nextId)) this.parts.nextId = Math.max(this.parts.nextId, saved.nextId);
  }
}
