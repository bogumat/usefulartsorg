import { Actuator, clamp } from './mechanics.js';
import { compassProgram, maxBytes, smileyProgram } from '../processes/gcode.js';

// The simulated drive belongs to the mill, so ejecting it or taking off
// the stepper kit keeps its files. Local file contents stay in this tab.
export class CncDrive {
  constructor(machine) {
    this.machine = machine;
    this.plug = new Actuator({ initial: 1, duration: .68 });
    this.files = [];
    this.page = null;
    this.reading = false;
  }
  loadExamples(height) {
    const { machine, files } = this;
    const index = files.indexOf(machine.program);
    files.splice(0, 2, smileyProgram(height), compassProgram(height));
    machine.defaultProgram = files[0];
    if (!machine.program || index === 0 || index === 1) machine.program = files[Math.max(0, index)];
  }
  get mounted() { return this.plug.value === 1 && !this.plug.moving; }
  get locked() {
    const m = this.machine;
    return !m.cnc || !!m.job || m.running || m.feeding || this.reading || this.plug.moving;
  }
  toggle() {
    if (this.locked) return;
    this.page = null;
    this.plug.set(this.mounted ? 0 : 1, true);
  }
  select(file) {
    if (this.locked || !this.mounted || !this.files.includes(file)) return;
    this.machine.program = file;
    this.machine.message = '';
    this.page = null;
  }
  async addFiles(files) {
    if (!files.length || this.locked || !this.mounted) return;
    this.reading = true;
    this.page = null;
    const first = this.files.length;
    try {
      for (const file of files) {
        // Disambiguate identical filenames, including built-in examples.
        const dot = file.name.lastIndexOf('.');
        const base = dot > 0 ? file.name.slice(0, dot) : file.name;
        let name = file.name;
        for (let n = 2; this.files.some(f => f.name === name); n++) {
          name = base + ' (' + n + ')' + file.name.slice(base.length);
        }
        const entry = { name };
        if (file.size > maxBytes) entry.error = 'Maximum program size is 4 MB';
        else {
          try { entry.source = await file.text(); }
          catch { entry.error = 'Could not read program'; }
        }
        this.files.push(entry);
      }
    } finally {
      this.reading = false;
    }
    this.select(this.files[first]);
  }
  get pageCount() { return Math.ceil(this.files.length / 3); }
  get rowHeight() { return this.pageCount > 1 ? 21 : 28; }
  turn(delta) {
    if (this.page !== null) this.page = clamp(this.page + delta, 0, this.pageCount - 1);
  }
  // Same 204 × 108 coordinates as the texture, independent of camera angle.
  tap(x, y, upload) {
    if (this.locked) return;
    if (!this.mounted) {
      if (y >= 85) this.toggle();
    } else if (this.page === null) {
      this.page = Math.max(0, Math.floor(this.files.indexOf(this.machine.program) / 3));
    } else if (y < 24) {
      if (x < 64) this.page = null;
      else if (x >= 144) upload();
    } else {
      const row = Math.floor((y - 24) / this.rowHeight);
      if (row < 3) this.select(this.files[this.page * 3 + row]);
      else if (this.pageCount > 1) this.turn(x < 102 ? -1 : 1);
    }
  }
}
