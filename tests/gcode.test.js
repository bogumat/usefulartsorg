import test from 'node:test';
import assert from 'node:assert/strict';
import { Machine } from '../src/workshop/machine.js';
import { definitions } from '../src/workshop/definitions.js';
import { planGcode, smiley } from '../src/workshop/gcode.js';

function mill(source) {
  const m = new Machine(definitions['sherline-5400']);
  m.setCnc(true);
  m.changeTool(m.process.tools.find(t => t.radius === 1));
  if (source !== undefined) m.program = { name: 'part.tap', source };
  return m;
}
function height(m, x, y) {
  const { nx, nz, field, dx, dz } = m.stock;
  return field[(nz / 2 - Math.round(y / dz)) * (nx + 1) + nx / 2 + Math.round(x / dx)];
}
const near = (a, b, tol = 0.004) => assert.ok(Math.abs(a - b) <= tol, a + ' vs ' + b);

test('CNC · built-in program engraves a ring, two eyes and a curved smile as one undoable cut', () => {
  const m = mill();
  assert.equal(m.program, smiley);
  m.runProgram();
  assert.ok(m.job.plan.seconds > 40 && m.job.plan.seconds < 42);
  m.playback = 20;
  for (let i = 0; i < 150; i++) m.advance(1 / 60);
  assert.equal(m.message, 'Program complete');
  assert.equal(m.job, null);
  assert.ok(!m.running && !m.feeding);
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
    near(height(m, x, y), 13, 0.01);
  }
  for (const [x, y] of [
    [0, 0],
    [0, 6],
    [0, -3],
    [-11, 7],
  ])
    near(height(m, x, y), 14);
  assert.equal(m.stock.history.length, 1);
  assert.ok(m.chips.count);
  m.undo();
  assert.equal(m.stock.volume, 0);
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
