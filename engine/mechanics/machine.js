import { angledTool } from '../processes/turning/tool-post.js';
import { DialIndicator } from '../processes/turning/indicator.js';
import { Axis, Motor, Stepper, Actuator, ClampedSlide, clamp } from './mechanics.js';
import { ChipCloud } from '../physics/chips.js';
import { LooseParts } from '../physics/parts.js';
import { planGcode, ProgramRun } from '../processes/gcode.js';
import { CncDrive } from './cnc-drive.js';
import { crossesClamp } from '../processes/milling/mill-setup.js';

function parts(specs, Component) {
  const result = Object.fromEntries(specs.map(spec => [spec.id, new Component(spec)]));
  if (Object.keys(result).length !== specs.length) throw Error('Duplicate ' + Component.name + ' id');
  return result;
}

// The simulation has no DOM, clock or Three.js dependencies. The same commands
// back panel controls, 3D handles, keyboard shortcuts and scripted passes.
export class Machine {
  constructor(definition) {
    this.spec = definition;
    this.axes = parts(definition.axes, Axis);
    this.inches = false;
    this.cnc = false;
    this.playback = 1;
    this.cabinet = !!definition.enclosure;
    this.steppers = {};
    if (definition.cnc) {
      this.usb = new CncDrive(this);
      for (const id of Object.keys(definition.cnc.axes)) {
        this.steppers[id] = new Stepper(this.axes[id], definition.cnc.stepsPerTurn);
      }
      this.jogSteps = definition.cnc.stepsPerTurn;
    }
    if (definition.gauge) this.gauge = new DialIndicator(definition.gauge);
    this.slides = parts(definition.slides ?? [], ClampedSlide);
    this.motors = parts(definition.motors, Motor);
    this.panels = parts(definition.enclosure?.panels ?? [], Actuator);
    this.fixture = new Actuator(definition.fixture);
    this.process = definition.process;
    this.parts = new LooseParts(this.process.supports);
    if (this.process.chips) this.chips = new ChipCloud(this.process.chips);
    this.drive = this.motors[this.process.drive];
    if (!this.drive || !this.axes[this.process.depth]) throw Error('Missing cutting drive or depth axis');
    this.tool = this.initialTool;
    this.load(this.process.blank);
  }
  // Operator text is presentation. A result code and the released part's
  // identity survive changes in phrasing and reordering of the bench.
  report(code, message, partId) { this.outcome = { code, message, partId }; }
  get message() { return this.outcome?.message ?? ''; }
  set message(message) { this.report('notice', message); }
  get releasedPart() {
    const result = this.outcome;
    if (result?.code === 'separated') return this.parts.items.find(p => p.id === result.partId);
  }
  get initialTool() { return this.spec.toolRack?.type === 'mill' ? null : this.process.tools[0]; }
  get position() {
    return Object.fromEntries(Object.entries(this.axes).map(([id, axis]) => [id, axis.position]));
  }
  get edge() {
    const post = this.slides.post;
    if (!post?.position) return this.tool;
    if (this.cached?.angle !== post.position || this.cached.tool !== this.tool) {
      this.cached = { angle: post.position, tool: this.tool, edge: angledTool(this.tool, post, this.spec.toolRack) };
    }
    return this.cached.edge;
  }
  get workpiece() { return this.stock?.dimensions; }
  get setup() { return this.stock?.setup; }
  get canPosition() { return !!this.setup && !this.fixture.moving && this.fixture.value > 0; }
  stockPoint(axes = this.position) {
    return this.process.point(axes, this.axes[this.process.depth].increment, this.setup);
  }
  get secured() { return !this.fixture.value && !this.fixture.moving; }
  get canCut() { return !!this.tool && this.secured && this.drive.enabled && this.drive.rpm > 0; }
  get canUndo() { return !!this.stock?.history.length && !this.job; }
  get undoReason() { return this.job ? 'Stop the program first' : ''; }
  get fixturePresent() { return !!this.stock || !this.spec.fixture.removable; }
  get running() { return Object.values(this.motors).some(m => m.enabled || m.rpm > 0); }
  get looseSlide() { return Object.values(this.slides).find(slide => !slide.secured); }
  get busy() {
    return this.running || this.feeding || this.usb?.plug.moving || this.parts.active || !!this.chips?.airborne || this.fixture.moving || Object.values(this.panels).some(p => p.moving)
      || Object.values(this.slides).some(s => s.clamp.moving);
  }
  get feeding() { return this.job ? !this.job.paused : Object.values(this.steppers).some(m => m.moving); }
  haltFeed() { for (const stepper of Object.values(this.steppers)) stepper.stop(); }
  setCnc(enabled) {
    if (!this.spec.cnc || this.cnc === enabled) return;
    this.stop();
    this.cnc = enabled;
    this.usb.page = null;
    for (const motor of Object.values(this.steppers)) motor.setEnabled(enabled);
  }
  jog(id, direction, repeat = false) {
    const axis = this.axes[id], motor = this.steppers[id];
    if (!this.cnc || !motor) return this.move(id, axis.position + direction * axis.spec.pitch);
    // Accumulate discrete taps, but don't queue a backlog on a long press.
    const from = !repeat && motor.moving && motor.jogDirection === direction ? motor.target : axis.ticks;
    this.command(id, (from + direction * this.jogSteps) * axis.quantum, direction);
  }
  command(id, position, jogDirection = 0) {
    if (!this.cnc || !this.steppers[id]) return this.move(id, position);
    if (this.sample || this.job) this.stop();
    this.message = '';
    this.steppers[id].command(position, jogDirection);
  }
  slideLimits(slide) { return slide.limits(this.position, this.workpiece); }
  // The cone can seat inside a drilled end, up to its contact with the lip.
  seatDepth(slide) {
    const bore = this.stock?.bore;
    if (!bore || !slide.tool?.taper) return 0;
    return Math.min(...this.stock.boreProfile().map(([d, r]) => d + r / slide.tool.taper));
  }
  toolGap(slide) {
    if (!this.stock || this.stock.parted || !slide.tool) return Infinity;
    return slide.position - this.axes[slide.spec.socket.feed].position - slide.reach - this.workpiece.length + this.seatDepth(slide);
  }
  fitAttachment(slide, tool, bit = null) {
    if (bit === true) bit = tool?.bit;
    if (bit && !tool?.bits?.includes(bit)) return;
    if (tool && !slide.spec.socket.tools.includes(tool)) return;
    this.stop();
    const previous = [slide.tool, slide.bit];
    slide.tool = tool;
    slide.bit = bit || null;
    const minimum = slide.minimum(this.position, this.workpiece);
    if (!tool || minimum <= slide.position) return;
    if (minimum > slide.spec.limits[1]) {
      [slide.tool, slide.bit] = previous;
      this.message = 'Retract Q or move carriage left';
      return;
    }
    // One fitting operation: release the base, make only the necessary
    // room, and return the clamp to its requested state. Leave all screws set.
    const shift = minimum - slide.position;
    const released = slide.released;
    slide.clamp.set(1);
    this.moveSlide(slide, minimum);
    if (!released) slide.clamp.set(0, true);
    this.message = 'Tailstock moved back ' + shift.toFixed(1) + ' mm';
  }
  selectBit(slide, bit) {
    const chuck = slide.spec.socket.tools.find(tool => tool.bits);
    if (chuck) this.fitAttachment(slide, chuck, slide.bit === bit ? null : bit);
  }
  selectCutter(tool) {
    this.changeTool(this.tool === tool ? this.initialTool : tool);
  }
  toggleAttachment(slide, tool) {
    this.fitAttachment(slide, slide.tool === tool ? null : tool);
  }
  toggleClamp(slide, animate = true) {
    this.stop();
    slide.clamp.set(slide.released ? 0 : 1, animate);
  }
  moveSlide(slide, position) {
    if (!slide.released) {
      this.message = 'Unbolt the ' + slide.spec.name.toLowerCase() + ' first';
      return;
    }
    this.message = '';
    if (slide.spec.angular && this.stock) {
      // Withdraw before swinging the insert, including across the centre of
      // a previously cut groove. No stock is removed while the post is loose.
      const clearance = this.workpiece.diameter / 2 + 2;
      if (this.axes.X.position < clearance) this.axes.X.moveTo(clearance);
    }
    slide.moveTo(position, this.position, this.workpiece);
  }
  // Use the same clearance in both directions, including when the slide
  // is locked and a leadscrew moves a neighbouring part towards it.
  limitAxis(id, value, axes, blank) {
    for (const slide of Object.values(this.slides)) {
      const limit = slide.spec.axisMax?.[id];
      if (!limit) continue;
      const drilling = this.canCut && slide.secured;
      const depth = slide.bit && blank && !this.stock.parted && id === slide.spec.socket.feed
        ? (drilling ? this.stock.drillLimit(slide.bit) : this.stock.clearDepth(slide.bit)) : this.seatDepth(slide);
      const max = limit(slide.position, axes, blank, slide, depth);
      if (value > max + 1e-8) {
        const atWork = slide.tool && blank && id === slide.spec.socket.feed &&
          Math.abs(slide.position - max - slide.reach - blank.length + depth) < 1e-6;
        if (atWork && slide.bit && !drilling) this.message = 'Start spindle to drill';
        else if (slide.tool && id === slide.spec.socket.feed && !atWork) this.message = 'Move carriage left to extend Q';
        else if (!atWork || slide.bit) this.message = slide.spec.name + ' travel limit';
        const step = this.axes[id].quantum;
        value = Math.floor(max / step + 1e-8) * step;
      }
    }
    return value;
  }
  zero() {
    if (this.job) this.stop();
    Object.values(this.axes).forEach(axis => axis.zero());
  }
  home() {
    const datum = this.stock ? this.process.datum(this.workpiece) : {};
    const start = this.stock ? this.process.home(this.workpiece) : Object.fromEntries(Object.keys(this.axes).map(id => [id, 0]));
    if (this.stock && this.edge?.lead) start.X -= Math.min(0, this.edge.lead[1]);
    for (const [id, axis] of Object.entries(this.axes)) {
      axis.moveTo(0, 1);
      axis.moveTo(datum[id] ?? 0);
      axis.zero();
      axis.moveTo(this.limitAxis(id, start[id] ?? 0, start, this.workpiece));
    }
  }
  stop() {
    const cutting = this.canCut;
    this.haltFeed();
    for (const motor of Object.values(this.motors)) motor.stop();
    this.sample = null;
    this.job = null;
    this.stock?.endPass();
    this.message = '';
    if (cutting) this.clearToolOverlap();
  }
  reset() {
    this.stop();
    this.chips?.clear();
    if (this.initialTool === null) this.tool = null;
    this.gauge?.reset();
    this.setup?.reset();
    for (const slide of Object.values(this.slides)) slide.reset();
    this.home();
    for (const motor of Object.values(this.motors)) motor.setSpeed(motor.spec.initial);
    this.fixture.set(this.stock ? 0 : 1);
    for (const panel of Object.values(this.panels)) panel.set(panel.spec.initial);
  }
  load(blank) {
    this.stop();
    if (blank) {
      const next = { ...blank };
      for (const [key, limits] of Object.entries(this.process.dimensions)) {
        if (!Number.isFinite(blank[key])) throw Error('Invalid ' + key);
        next[key] = clamp(blank[key], ...limits);
      }
      for (const slide of Object.values(this.slides)) {
        if (slide.position < (slide.spec.blankMinimum?.(next, slide) ?? -Infinity)) {
          this.message = 'Move ' + slide.spec.name.toLowerCase() + ' back to load blank';
          return;
        }
      }
      if (next.height !== this.blank?.height) this.usb?.loadExamples(next.height);
      this.blank = next;
      this.stock = new this.process.stock(this.blank);
    } else this.stock = null;
    this.gauge?.reset();
    this.chips?.clear();
    this.fixture.set(blank ? 0 : 1);
    this.home();
  }
  retract() {
    if (!this.stock) return;
    const id = this.process.depth;
    this.axes[id].moveTo(this.process.home(this.workpiece)[id] - Math.min(0, this.edge?.lead?.[1] ?? 0));
  }
  flipStock() { this.remount(false); }
  resetStock() { this.remount(true); }
  remount(reset) {
    if (!this.stock) return;
    this.stop();
    const open = this.fixture.target;
    this.stock.remount(reset);
    if (reset) this.chips?.clear();
    else this.chips?.clearWorkSurface();
    this.clearStock();
    // Return to the previous clamp setting once the new face is in place.
    this.fixture.set(1);
    this.fixture.set(open, true);
  }
  changeTool(tool) {
    if (tool !== null ? !this.process.tools.includes(tool) : this.initialTool !== null) return;
    this.stop();
    this.tool = tool;
    this.retract();
    if (this.setup) this.clearClamps();
  }
  undo() {
    this.stop();
    const flipped = this.stock?.flipped;
    const released = this.stock?.history.at(-1)?.released;
    if (released) {
      for (const part of [...this.parts.items]) if (released.includes(part.id)) this.parts.remove(part);
    }
    this.stock?.undo();
    if (this.stock?.flipped !== flipped) this.chips?.clearWorkSurface();
    this.clearStock();
    this.chips?.undo(this.stock?.volume ?? 0);
  }
  clearStock() {
    if (!this.stock) return;
    // Restoring a larger diameter may bottom out the plunger.
    if (this.gauge?.active) this.gauge.move(this.stock, this.gauge.station);
    for (const slide of Object.values(this.slides)) {
      if (this.toolGap(slide) < -1e-6) this.axes[slide.spec.socket.feed].moveTo(0);
      // Reset or undo can replace a short remnant with the full-length bar.
      const minimum = slide.spec.blankMinimum?.(this.workpiece, slide);
      if (slide.position < minimum) {
        const released = slide.released;
        slide.clamp.set(1);
        this.moveSlide(slide, minimum);
        if (!released) slide.clamp.set(0, true);
      }
    }
    // Leave a raised head or a backed-off cross slide clear of the fixture.
    const id = this.process.depth;
    if (this.axes[id].position < this.process.home(this.workpiece)[id]) this.retract();
  }
  setFixture(value, animate = false) {
    this.stop();
    if (this.setup && value === 0) this.setup.seat();
    this.fixture.set(value, animate);
    if (this.setup) this.clearClamps(this.fixture.target);
  }
  clearClamps(open = this.fixture.value) {
    const limits = this.process.clampLimits(this.workpiece, this.tool, this.setup, open);
    const p = this.position;
    if (crossesClamp(p, p, limits)) this.axes.Z.moveTo(limits[0].z + .5);
  }
  moveStock(x, z) {
    if (!this.canPosition) return;
    this.haltFeed();
    if (this.tool && this.stockPoint().y < this.blank.height) this.retract();
    this.setup.move(x, z);
    this.clearClamps();
  }
  moveStepClamp(stud, x) {
    if (!this.canPosition) return;
    this.haltFeed();
    this.setup.moveClamp(stud, x);
    this.clearClamps();
  }
  toggle(motor = this.drive) {
    this.setPower(motor, motor.enabled ? 'off' : 'on');
  }
  setPower(motor, mode) {
    if (this.job) this.stop();
    this.message = '';
    if (mode !== 'off' && this.looseSlide) {
      this.message = 'Tighten the ' + this.looseSlide.spec.name.toLowerCase() + ' first';
      return;
    }
    if (mode !== 'off' && !this.secured && this.fixturePresent) {
      this.message = 'Close the ' + this.spec.fixture.name.toLowerCase() + ' first';
      return;
    }
    const wasEnabled = motor.enabled;
    motor.setMode(mode);
    if (motor === this.drive && wasEnabled !== motor.enabled) {
      if (motor.enabled && this.stock) this.stock.parted = false;
      this.haltFeed();
      this.sample = null;
      this.stock?.endPass();
      if (!motor.enabled) this.clearToolOverlap();
    }
  }
  move(id, position) {
    this.steppers[id]?.stop();
    if (this.sample || this.job) this.stop();
    this.moveAxis(id, position);
  }
  moveAxis(id, position) {
    const axes = this.position;
    const result = this.stock ? this.process.constrain(id, position, axes, this.workpiece, this.edge, this.setup, this.fixture.value) : { value: position };
    this.message = result.message || '';
    const axis = this.axes[id];
    const target = axis.ticksAt(this.limitAxis(id, result.value, axes, this.workpiece));
    axis.ticks = this.stock && this.tool && !this.canCut ? this.limitTool(axis, target, axes) : target;
  }
  // A saved pose from an older version, or power cut between a move and
  // the next simulation frame, can leave the cutter inside intact stock.
  clearToolOverlap() {
    if (!this.stock || !this.tool) return;
    const axis = this.axes[this.process.depth];
    const tip = this.stockPoint();
    if (!this.stock.blocks(tip, tip, this.edge)) return;
    const target = axis.ticks;
    this.retract();
    axis.ticks = this.limitTool(axis, target, this.position);
  }
  limitTool(axis, target, axes) {
    const { ticks, stride, quantum, spec: { id } } = axis;
    const { depth } = this.process;
    if (target === ticks || (id === depth && target > ticks)) return target;
    const from = this.stockPoint(axes);
    const at = tick => this.stockPoint({ ...axes, [id]: tick * quantum });
    const to = at(target);
    // Independent axes such as the quill have their own stops in limitAxis.
    if (from.x === to.x && from.y === to.y && from.z === to.z) return target;
    if (!this.stock.blocks(from, to, this.edge)) return target;

    // A long move can end in free space beyond a wall. Bisect swept prefixes
    // in whole screw divisions so rounding never advances past first contact.
    const step = Math.sign(target - ticks) * stride;
    let clear = 0, blocked = Math.ceil(Math.abs(target - ticks) / stride);
    while (blocked - clear > 1) {
      const mid = Math.floor((clear + blocked) / 2);
      if (this.stock.blocks(from, at(ticks + mid * step), this.edge)) blocked = mid;
      else clear = mid;
    }
    this.haltFeed();
    this.message = this.drive.enabled ? 'Tool contact' : 'Tool contact · Spindle off';
    return ticks + clear * step;
  }
  cut(point) {
    if (!this.stock || !this.canCut) return;
    const hit = this.stock.cut(point ?? this.stockPoint(), this.edge);
    if (hit) this.chips?.emit(hit, this);
    if (hit?.released?.length) {
      const pass = this.stock.history.at(-1);
      pass.released = hit.released.map(piece => this.parts.release(this, piece));
    }
    if (this.stock.parted || hit?.released?.length) {
      const program = this.job;
      this.stop();
      // Leave room to lift the released cutout past the tool and clamps.
      if (program) this.axes.Z.moveTo(this.process.datum(this.workpiece).Z + 58);
      if (hit?.released?.length) this.report('separated', 'Part separated', this.stock.history.at(-1).released.at(-1));
      else this.report('trimmed', 'End trimmed');
      return;
    }
    for (const slide of Object.values(this.slides)) {
      if (!slide.bit || !slide.secured) continue;
      const chips = this.stock.drill(-this.toolGap(slide), slide.bit);
      if (chips) this.chips?.emit(chips, this);
    }
  }
  runProgram() {
    if (!this.usb?.mounted || this.usb.locked || !this.tool || !this.stock || !this.secured || this.program.error) return;
    this.usb.page = null;
    this.stop();
    try {
      this.job = new ProgramRun(planGcode(this.program.source, this));
    } catch (error) {
      this.report('fault', error.message);
    }
  }
  // Check the same path for the Run button and the actual pass.
  planSample() {
    if (!this.tool || !this.stock) return {};
    const path = this.process.sample(this.workpiece, this.edge, this.setup);
    if (this.setup) {
      const limits = this.process.clampLimits(this.workpiece, this.edge, this.setup);
      if (path.some(([, p], i) => i && crossesClamp(path[i-1][1], p, limits))) {
        return { error: 'Step clamp in sample path' };
      }
    }
    for (const slide of Object.values(this.slides)) {
      if (path.some(([, axes]) => slide.position < slide.minimum(axes, this.workpiece))) {
        return { error: 'Move ' + slide.spec.name.toLowerCase() + ' back for sample cut' };
      }
    }
    return { path };
  }
  sampleCut() {
    if (this.sample) { this.stop(); return; }
    if (!this.tool || !this.stock || !this.secured || this.looseSlide) return;
    this.stop();
    const { path, error } = this.planSample();
    if (error) { this.message = error; return; }
    for (const [id, value] of Object.entries(path[0][1])) this.axes[id].moveTo(value);
    this.setPower(this.drive, 'on');
    this.sample = { elapsed: 0, path };
  }
  advance(dt) {
    this.usb?.plug.advance(dt);
    if (this.usb?.page != null && this.usb.locked) this.usb.page = null;
    if (!this.job) for (const motor of Object.values(this.motors)) motor.advance(dt);
    for (const panel of Object.values(this.panels)) panel.advance(dt);
    for (const slide of Object.values(this.slides)) slide.clamp.advance(dt);
    this.fixture.advance(dt);
    if (this.job) {
      this.job.advance(this, dt * this.playback);
    } else if (this.feeding) {
      const { feedRate, jogRate } = this.spec.cnc;
      for (const [id, motor] of Object.entries(this.steppers)) {
        motor.advance(dt, this.drive.enabled ? feedRate : jogRate, position => this.moveAxis(id, position));
      }
    }
    if (this.sample) {
      const { path } = this.sample;
      const time = this.sample.elapsed = Math.min(this.sample.elapsed + dt, path.at(-1)[0]);
      const i = path.findIndex(([end], index) => index > 0 && time <= end);
      const [start, a] = path[i - 1], [end, b] = path[i];
      const fraction = (time - start) / (end - start);
      for (const id in a) this.axes[id].moveTo(a[id] + fraction * (b[id] - a[id]));
      this.cut();
      if (time >= path.at(-1)[0] && this.sample) {
        this.toggle();
        this.report('sample-complete', 'Sample complete');
      }
    } else if (!this.job) this.cut();
    this.chips?.advance(this, dt);
    this.parts.advance(this, dt);
  }
}
