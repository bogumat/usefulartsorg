import test from 'node:test';
import assert from 'node:assert/strict';
import { maxLaserGcodeBytes, parseLaserGcode } from '../../../engine/processes/laser/laser-gcode.js';

const read = text => parseLaserGcode(text,'outline.nc');
const near = (a,b,tolerance = 1e-9) => assert.ok(Math.abs(a-b) <= tolerance, a + ' vs ' + b);

test('D1 · LightBurn preamble, compact modal moves and D1 setup yield only the powered artwork', () => {
  const job = read(`%\r
; registration and setup
M17 S1
M106 S0
M101
M205 X406 Y390 S1
N1 G00 G17 G40 G21 G54
G90 G94 G80
M4
M8
G0X100Y50
G1X108F600S500 (edge)
Y56
x100 ; ignored G1 S1000 F90
Y50
M5
M9
G0 X-200Y800
M18
M30
%`);
  assert.deepEqual(job,{
    width:8, height:6, size:10,
    strokes:[{ points:[[-4,3],[4,3],[4,-3],[-4,-3],[-4,3]], power:50, speed:600 }],
  });
});

test('D1 · feed and power changes split paths and beam-off moves never connect them', () => {
  const { strokes } = read(`M03 S200
G1 F600 X1
X2
X3 S400
F900
X4
X5 S0
X6 S400
M05
G1 X8
M03
X9
G00 X10
G01 X12
M2
G1 X100`);
  assert.deepEqual(strokes.map(s=>[s.power,s.speed,s.points.map(p=>p[0])]),[
    [20,600,[-6,-5,-4]], [40,600,[-4,-3]], [40,900,[-3,-2]],
    [40,900,[-1,0]], [40,900,[2,3]], [40,900,[4,6]],
  ]);
});

test('D1 · repeated passes keep identical coordinates and use the configured S scale', () => {
  const loop = 'G1X6Y0\nY4\nX0\nY0\n';
  const text = 'M4 F900 S255\n'+loop+'G0X0Y0\n'+loop+'S0\nS255\n'+loop;
  assert.equal(read(text).strokes[0].power,25.5);
  const { strokes } = parseLaserGcode(text,'loops.gc',255);
  assert.equal(strokes.length,3);
  assert.equal(strokes[0].power,100);
  assert.deepEqual(strokes[0],strokes[1]);
  assert.deepEqual(strokes[1],strokes[2]);
});

test('D1 · inches, relative moves and work zero preserve physical feed and dimensions', () => {
  const { strokes, width, height } = read(`G20 G91
G0 X2 Y1
M4 S125
G1 X1 F60
Y-.5
G21 G90
G92 X0 Y0
X-25.4
Y12.7`);
  near(width,25.4);
  near(height,12.7);
  assert.equal(strokes.length,1);
  near(strokes[0].speed,1524);
  const expected = [[-12.7,-6.35],[12.7,-6.35],[12.7,6.35],[-12.7,6.35],[-12.7,-6.35]];
  strokes[0].points.forEach(([x,y],i) => {
    near(x,expected[i][0]);
    near(y,expected[i][1]);
  });
});

test('D1 · XY arcs are sampled before Y inversion, including full circles and signed radii', () => {
  const path = 'G0 X10 Y0\nM4 F600 S1000\n';
  const circle = read(path+'G3 I-10 J0');
  const points = circle.strokes[0].points;
  assert.ok(points.length > 36);
  assert.deepEqual(points[0],points.at(-1));
  assert.ok(points[1][1] < points[0][1]);
  near(circle.width,20,.02);
  near(circle.height,20,.02);
  near(circle.size,20,.02);
  const cw = read(path+'G90.1 G2 X0 Y-10 I0 J0').strokes[0].points;
  assert.ok(cw[1][1] > cw[0][1]);
  const small = read(path+'G2 X0 Y-10 R10');
  const large = read(path+'G2 X0 Y-10 R-10');
  assert.ok(large.strokes[0].points.length > small.strokes[0].points.length*2);
});

test('D1 · unsupported motion or malformed words reject the whole file with a source line', () => {
  const source = 'M3 S500\nG1 X1 F420\n';
  for (const invalid of [
    'M6 T1','G1 Z-2','X2 E.05','M104 S220','G18','G28','M0','M102 S0.6','M106 S255',
    'G4 P1','G0 G1 X2','M5 M3','X2X3','X1.2.3','Y','G1 X3 #1','X5 (unclosed',
    'M205 X100 Y100 G1','F0','F.00001','S-1','S1001','G2 X2','G3 X30 R2','I5','X100001','G80 X3',
  ]) assert.throws(()=>read(source+invalid),/Line 3/,invalid);
  assert.throws(()=>read('M4 S500\nG1 X1'),/feed rate/);
  for (const file of ['','G1 F600 S400 X1','M4 S1000 G0 X10','M3 G1 F600 S0 Y8','M3 S400 F600 G1 X0Y0'])
    assert.throws(()=>read(file),/No powered XY moves/);
  assert.throws(()=>parseLaserGcode(source,'print.3mf.gcode'),/XY laser/);
  assert.throws(()=>parseLaserGcode(source,'outline.nc',0),/maximum laser power/);
});

test('D1 · input, expanded arcs and disconnected strokes are bounded', () => {
  assert.throws(()=>read(' '.repeat(maxLaserGcodeBytes+1)),/1 MiB/);
  assert.throws(()=>read('é'.repeat(maxLaserGcodeBytes/2+1)),/1 MiB/);
  assert.throws(()=>read('G91 M3 F600 S1000\n'+'G2 I10\n'.repeat(750)),/50,000 moves/);
  assert.throws(()=>read('M4 F600 S1000\n'+'G0X0\nG1X1\n'.repeat(5001)),/5,000 strokes/);
});
