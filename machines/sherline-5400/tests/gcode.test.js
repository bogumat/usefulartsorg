import test from 'node:test';
import assert from 'node:assert/strict';
import { Machine } from '../../../engine/mechanics/machine.js';
import { definitions } from '../../../tools/build/definitions.js';
import { planGcode } from '../../../engine/processes/gcode.js';

function mill(source) {
  const m = new Machine(definitions['sherline-5400']);
  m.setCnc(true);
  m.changeTool(m.process.tools.find(t => t.radius === 1));
  if (source !== undefined) m.program = { name: 'part.tap', source };
  return m;
}
function height(m, x, y) {
  const { nx, nz, field, dx, dz } = m.stock;
  return field[Math.round(nz / 2 - y / dz) * (nx + 1) + Math.round(nx / 2 + x / dx)];
}
const near = (a, b, tol = 0.004) => assert.ok(Math.abs(a - b) <= tol, a + ' vs ' + b);

test('CNC · Smiley parts off a beaded medallion on the seventh pass as one undoable cut', () => {
  const m = mill();
  assert.equal(m.program, m.defaultProgram);
  assert.equal(m.program.name, 'Smiley.nc');
  const cutter = m.tool;
  m.runProgram();
  const { moves, origin } = m.job.plan;
  const laps = moves.filter(s => s.to.X === 13.8 && s.to.Y === 18.4 && s.from.Y < s.to.Y && s.type === 'feed');
  assert.deepEqual(laps.map(s => Math.round(origin.Z - s.to.Z)), [2, 4, 6, 8, 10, 12, 14]);
  m.playback = 20;
  for (let i = 0; m.job && m.job.current.line < laps.at(-1).line && i < 1200; i++) m.advance(1 / 60);
  assert.equal(m.parts.items.length, 0);
  near(height(m, -23, 0), 2, 0.01);
  for (let i = 0; m.job && i < 100; i++) m.advance(1 / 60);
  assert.equal(m.message, 'Part separated');
  assert.equal(m.job, null);
  assert.equal(m.tool, cutter);
  assert.ok(m.axes.Z.reading > 0);
  assert.ok(!m.running && !m.feeding);
  assert.equal(m.parts.items.length, 1);
  const [part] = m.parts.items;
  near(part.stock.spec.length, 44);
  near(part.stock.spec.width, 44);
  near(height(m, 0, 0), 0);
  near(height(part, 0, 14), 0);
  near(height(part, 0, 20.5), 13.4, 0.01);
  for (const [x, y] of [
    [18, 0],
    [0, 18],
    [-18, 0],
    [0, -18],
    [-6, 6],
    [6, 6],
    [-10, -3],
    [0, -10],
    [10, -3],
  ]) {
    near(height(part, x, y), 13, 0.01);
  }
  for (const [x, y] of [
    [0, 0],
    [0, 6],
    [0, -3],
    [-11, 7],
  ])
    near(height(part, x, y), 14);
  assert.equal(m.stock.history.length, 1);
  assert.ok(m.chips.count);
  m.undo();
  assert.equal(m.stock.volume, 0);
  assert.equal(m.parts.items.length, 0);
  near(height(m, 0, 0), 14);
});

test('CNC · Smiley follows blank thickness without replacing an uploaded file', () => {
  const m = mill();
  m.load({ ...m.blank, height: 9.5 });
  m.runProgram();
  assert.equal(m.program, m.defaultProgram);
  const { origin, moves } = m.job.plan;
  near(origin.Z - Math.min(...moves.map(s => s.to.Z)), 9.5);
  m.playback = 20;
  for (let i = 0; m.job && i < 1000; i++) m.advance(1 / 60);
  assert.equal(m.parts.items.length, 1);
  const uploaded = { name: 'Smiley.nc', source: 'G0 X3' };
  m.program = uploaded;
  m.load({ ...m.blank, height: 12 });
  assert.equal(m.program, uploaded);
  assert.match(m.defaultProgram.source, /G1 Z-12 /);
});

test('CNC · only the user selects a tool, even for a file with T and M6', () => {
  const m = new Machine(definitions['sherline-5400']);
  m.setCnc(true);
  m.runProgram();
  assert.equal(m.tool, null);
  assert.equal(m.job, null);
  m.program = { name: 'tool.nc', source: 'T9 M6\nG1 Z-1 F120\nG0 Z2\nM30' };
  planGcode(m.program.source, m);
  m.runProgram();
  assert.equal(m.tool, null);
  assert.equal(m.job, null);
  const cutter = m.process.tools.find(t => t.name === '1 mm end mill');
  m.changeTool(cutter);
  m.runProgram();
  assert.equal(m.tool, cutter);
  m.advance(5);
  assert.equal(m.message, 'Program complete');
  assert.equal(m.tool, cutter);
  m.program = m.defaultProgram;
  m.runProgram();
  assert.equal(m.tool, cutter);
  m.stop();
  assert.equal(m.tool, cutter);
});

test('CNC · the touchscreen selects Compass and ejection is locked until the job finishes', () => {
  const m = mill(), { usb, tool } = m;
  assert.ok(usb.mounted);
  assert.deepEqual(usb.files.map(f => f.name), ['Smiley.nc', 'Compass.nc']);
  usb.tap(170, 97);
  assert.equal(usb.page, 0);
  usb.tap(60, 66);
  assert.equal(m.program.name, 'Compass.nc');
  assert.equal(usb.page, null);
  assert.equal(m.job, null);
  m.load({ ...m.blank, height: 8.5 });
  assert.equal(m.program, usb.files[1]);
  m.runProgram();
  assert.ok(m.job);
  usb.toggle();
  m.job.pause(m);
  usb.toggle();
  usb.select(usb.files[0]);
  assert.ok(usb.mounted);
  assert.equal(m.program.name, 'Compass.nc');
  m.job.paused = false;
  m.playback = 20;
  for (let i = 0; m.job && i < 1000; i++) m.advance(1 / 60);
  assert.equal(m.message, 'Part separated');
  assert.equal(m.parts.items.length, 1);
  near(height(m.parts.items[0], 16, 0), 7.5, 0.01);
  assert.equal(m.tool, tool);
  assert.ok(!usb.locked);
});

test('CNC · USB files survive removal, reinsertion and switching between manual and CNC', async () => {
  const m = mill(), { usb, tool } = m;
  const local = { name: 'Smiley.nc', size: 20, text: async () => 'G1 Z-1 F120\nG0 Z1' };
  let requested = false;
  usb.tap(175, 97);
  usb.tap(180, 12, () => { requested = true; });
  assert.ok(requested);
  const pending = usb.addFiles([local, local]);
  usb.toggle();
  assert.ok(usb.mounted && usb.locked);
  await pending;
  assert.deepEqual(usb.files.map(f => f.name), ['Smiley.nc', 'Compass.nc', 'Smiley (2).nc', 'Smiley (3).nc']);
  assert.equal(m.program, usb.files[2]);
  usb.tap(175, 97);
  usb.tap(176, 99);
  assert.equal(usb.page, 1);
  usb.tap(65, 36);
  assert.equal(m.program, usb.files[3]);
  usb.toggle();
  assert.ok(!usb.mounted && usb.plug.moving && m.busy);
  m.advance(1);
  m.runProgram();
  assert.equal(m.job, null);
  await usb.addFiles([local]);
  usb.select(usb.files[0]);
  assert.equal(usb.files.length, 4);
  m.setCnc(false);
  m.setCnc(true);
  assert.ok(!usb.mounted);
  usb.tap(170, 97);
  m.runProgram();
  assert.equal(m.job, null);
  m.advance(1);
  assert.ok(usb.mounted);
  assert.equal(m.program, usb.files[3]);
  usb.tap(170, 97);
  assert.equal(usb.page, 1);
  usb.tap(10, 12);
  assert.equal(usb.page, null);
  m.runProgram();
  m.advance(4);
  assert.equal(m.message, 'Program complete');
  assert.equal(m.tool, tool);
});

test('CNC · failed file reads do not block selecting other USB programs', async () => {
  const m = mill();
  await m.usb.addFiles([
    { name: 'large.tap', size: 5 * 1024 * 1024 },
    { name: 'gone.nc', size: 42, text: async () => { throw Error('unavailable'); } },
  ]);
  assert.match(m.program.error, /4 MB/);
  m.runProgram();
  assert.equal(m.job, null);
  m.usb.select(m.usb.files.at(-1));
  assert.match(m.program.error, /Could not read/);
  m.usb.select(m.defaultProgram);
  m.runProgram();
  assert.ok(m.job);
});

test('CNC · compact modal code, comments, inch conversion, relative motion, feed timing and work offsets', () => {
  const m = mill('%\r\no0023\r\nN1 g20g90 (inch) G1x.1y+.1f6 ; diagonal\r\nG91\r\nx-.1\r\nM2\r\nG0X999\r\n%');
  m.move('X', 4);
  m.zero();
  const start = m.position;
  m.runProgram();
  near(m.job.plan.seconds, Math.SQRT2 + 1);
  m.advance(Math.SQRT1_2);
  near(m.axes.X.reading, 1.27);
  near(m.axes.Y.reading, 1.27);
  m.advance(2);
  near(m.position.X, start.X);
  near(m.axes.Y.reading, 2.54);
  assert.equal(m.stock.volume, 0);
});

test('CNC · XY arcs, signed radius, absolute centres and helical Z', () => {
  const m = mill();
  const plan = cmd => planGcode('G21 G90 G1 F60 X5\n' + cmd, m);
  const ccw = plan('G3 X0 Y5 R5');
  const cw = plan('G2 X0 Y5 R-5');
  near(ccw.seconds, 5 + Math.PI * 2.5, 0.02);
  near(cw.seconds, 5 + Math.PI * 7.5, 0.03);
  assert.ok(Math.min(...cw.moves.map(s => s.to.Y)) < -4.99);
  const helix = plan('G90.1 G2 I0 J0 Z-1.5');
  assert.ok(helix.moves[1].to.Y < 0);
  near(helix.moves.at(-1).to.Z - helix.origin.Z, -1.5);
  near(helix.moves.at(-1).to.X, 5);
});

test('CNC · uploaded paths cut with the selected tool, follow holds and spindle commands, and pause exactly', () => {
  const source = 'G21 G17 G90 G54\nT1 M6\nS1600 M03\nG4 P1\nG1 Z-1 F60\nM0\nX5 F120\nG0 Z2\nM5\nM30';
  const m = mill(source);
  m.runProgram();
  m.advance(0.5);
  assert.equal(m.drive.target, 1600);
  assert.equal(m.stock.volume, 0);
  m.advance(3);
  assert.ok(m.job.paused && !m.running);
  near(m.axes.Z.reading, -1);
  const volume = m.stock.volume;
  assert.ok(volume > 0);
  m.advance(10);
  assert.equal(m.stock.volume, volume);
  m.job.paused = false;
  m.advance(1);
  near(m.axes.X.reading, 2);
  m.job.pause(m);
  m.advance(1);
  near(m.axes.X.reading, 2);
  m.job.paused = false;
  m.advance(8);
  assert.equal(m.message, 'Program complete');
  assert.equal(m.stock.history.length, 1);
  near(m.axes.X.reading, 5);
  near(m.axes.Z.reading, 2);
  const big = mill(source);
  big.changeTool(big.process.tools[0]);
  big.runProgram();
  big.advance(3);
  assert.ok(big.stock.volume > 8 * volume);
});

test('CNC · check the entire file before any motion, including a diagonal between clear endpoints', () => {
  for (const [cmd, message] of [
    ['G81 X1', /Unsupported G81/],
    ['G1 Xnan', /Invalid word/],
    ['X1 X3', /Repeated X/],
    ['G1 X99.0^', /Invalid word/],
    ['G1 F0 X2', /feed rate/],
    ['G90G91', /Conflicting/],
    ['G2 X10 R2', /radius/],
    ['G3 X1 I3', /endpoints/],
    ['G1 X111', /X travel/],
    ['G0 Z-20', /table/],
    ['G0 X34 Y12', /clamp/],
    ['T1 M6\nT2 M6', /Multiple tools/],
    ['G0 X26 Y30\nG0 X50 Y5', /clamp/],
    ['G0 X20 Y0\nG3 X20 Y0 I13 J0', /clamp/],
  ]) {
    const m = mill('G0 Z1\nG1 Z-1 F80\n' + cmd);
    const start = m.position;
    m.runProgram();
    assert.equal(m.job, null, cmd);
    assert.match(m.message, /^Line [34]/);
    assert.match(m.message, message);
    assert.deepEqual(m.position, start);
    assert.equal(m.stock.volume, 0);
  }
  assert.throws(() => planGcode('(no commands)', mill()), /No movement/);
});

test('CNC · unpowered moves and rapid traverses cannot cut, even in a single long frame', () => {
  for (const cmd of ['G0 Z-2', 'M5\nG1 Z-2 F180']) {
    const m = mill('G0 Z3\n' + cmd + '\nG1 X10');
    m.runProgram();
    m.advance(60);
    assert.match(m.message, /Rapid into stock|Spindle off/);
    assert.equal(m.stock.volume, 0);
    assert.ok(!m.job && !m.running);
    near(m.axes.X.reading, 0);
  }
});

test('CNC · workholding, jog, reset, stop and tooling interlock with the program', () => {
  const m = mill();
  m.changeTool(null);
  m.runProgram();
  assert.ok(!m.job);
  m.changeTool(m.process.tools[0]);
  m.setFixture(1);
  m.runProgram();
  assert.ok(!m.job);
  for (const action of [
    p => p.stop(),
    p => p.command('X', 1),
    p => p.zero(),
    p => p.move('Y', 1),
    p => p.setFixture(1),
    p => p.setCnc(false),
    p => p.changeTool(null),
    p => p.reset(),
    p => p.toggle(),
  ]) {
    const p = mill();
    p.runProgram();
    p.advance(5);
    assert.ok(p.job && p.stock.volume > 0);
    action(p);
    assert.ok(!p.job && !p.running);
    const volume = p.stock.volume;
    p.advance(20);
    assert.equal(p.stock.volume, volume);
  }
});

test('CNC · a rapid to work Z0 touches the surface even when reset rounds the datum down', () => {
  const m = mill('G0 Z0\nG1 X5 F120 S1750\nG1 Z-1\nG0 Z1');
  m.reset();
  m.changeTool(m.process.tools[1]);
  m.runProgram();
  m.advance(1);
  assert.equal(m.drive.target, 1750);
  assert.equal(m.stock.volume, 0);
  m.advance(8);
  assert.equal(m.message, 'Program complete');
  assert.ok(m.stock.volume > 0);
});
