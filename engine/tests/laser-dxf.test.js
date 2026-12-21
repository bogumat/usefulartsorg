import test from 'node:test';
import assert from 'node:assert/strict';
import { dxfPaths } from '../processes/laser/dxf.js';
import { parseVector } from '../processes/laser/vectors.js';

const drawing = (entities, units = 4, tables = []) => [
  0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, units, 0, 'ENDSEC',
  ...tables, 0, 'SECTION', 2, 'ENTITIES', ...entities, 0, 'ENDSEC', 0, 'EOF',
].join('\r\n');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b);
const line = [0, 'LINE', 10, 0, 20, 0, 11, 2, 21, 1];
const circle = [0, 'CIRCLE', 10, 3, 20, 2, 40, 1];

test('DXF honours insertion units and keeps separate entities in Y-down bed coordinates', () => {
  const [segment, ring] = dxfPaths(drawing([...line, ...circle], 1));
  assert.deepEqual(segment, [[0, 0], [50.8, -25.4]]);
  assert.deepEqual(ring[0], ring.at(-1));
  near(ring[0][0], 101.6);
  near(ring[(ring.length - 1) / 4][1], -76.2);
  assert.deepEqual(dxfPaths(drawing(line, 0)), [[[0, 0], [2, -1]]]);
});

test('DXF arcs cross zero degrees counterclockwise in the original drawing', () => {
  const [path] = dxfPaths(drawing([0, 'ARC', 10, 0, 20, 0, 40, 10, 50, 270, 51, 90]));
  near(path[0][1], 10);
  near(path.at(-1)[1], -10);
  near(path[(path.length - 1) / 2][0], 10);
  assert.ok(path.every(([x]) => x > -1e-8));
});

test('DXF joins unambiguous closed contours across unordered or reversed CAD entities', () => {
  const edge = (x, y, u, v) => [0,'LINE',10,x,20,y,11,u,21,v];
  const square = [...edge(0,0,20,0), ...edge(0,10,20,10), ...edge(0,0,0,10), ...edge(20,10,20,0)];
  assert.deepEqual(dxfPaths(drawing(square)), [[[0,0],[20,0],[20,-10],[0,-10],[0,0]]]);
  const arc = [0,'ARC',10,0,20,0,40,10,50,0,51,180];
  const { paths } = parseVector(drawing([...arc, ...edge(10,0,-10,0)]), 'half.dxf');
  assert.equal(paths.length, 1);
  assert.deepEqual(paths[0][0], paths[0].at(-1));
  assert.equal(dxfPaths(drawing([...square, ...edge(20,0,30,0)])).length, 5, 'ambiguous branch');
  assert.equal(dxfPaths(drawing([...square, 8, 'Guide'])).length, 4, 'different layers');
  assert.equal(dxfPaths(drawing([...square, 8, '0'])).length, 1, 'default layer');
});

test('DXF import centres and normalises a closed outline without double-closing it', () => {
  const data = drawing([0, 'LWPOLYLINE', 90, 4, 70, 1,
    10, 2, 20, 3, 10, 5, 20, 3, 10, 5, 20, 7, 10, 2, 20, 3], 5);
  const { width, height, size, paths } = parseVector(data, 'triangle.DXF');
  assert.deepEqual([width, height, size], [30, 40, 50]);
  assert.deepEqual(paths, [[[-.6, .8], [.6, .8], [.6, -.8], [-.6, .8]]]);
});

test('DXF compact and legacy polylines retain signed bulges including the closing segment', () => {
  const [closed, open] = dxfPaths(drawing([
    0, 'LWPOLYLINE', 90, 2, 70, 129, 10, 0, 20, 0, 42, 1, 10, 8, 20, 0, 42, 1,
    0, 'POLYLINE', 66, 1, 70, 0, 0, 'VERTEX', 10, 0, 20, 0, 42, -1,
    0, 'VERTEX', 10, 8, 20, 0, 0, 'SEQEND',
  ]));
  assert.deepEqual(closed[0], closed.at(-1));
  near(closed[(closed.length - 1) / 4][1], 4);
  near(closed[3 * (closed.length - 1) / 4][1], -4);
  near(open[(open.length - 1) / 2][1], -4);
  assert.deepEqual(open.at(-1), [8, 0]);
});

test('DXF excludes hidden layers, invisible entities, block definitions and paper space', () => {
  const tables = [
    0, 'SECTION', 2, 'TABLES', 0, 'LAYER', 2, 'guide', 62, -7, 0, 'ENDSEC',
    0, 'SECTION', 2, 'BLOCKS', ...circle, 0, 'ENDSEC',
  ];
  const result = dxfPaths(drawing([...line, ...circle, 8, 'Guide', ...line, 60, 1, ...line, 67, 1], 4, tables));
  assert.deepEqual(result, [[[0, 0], [2, -1]]]);
});

test('DXF rejects partial, non-planar, unsupported and excessive geometry', () => {
  assert.throws(() => dxfPaths('AutoCAD Binary DXF\r\n\0'), /ASCII/);
  assert.throws(() => dxfPaths(drawing([...line, 0, 'SPLINE'])), /SPLINE/);
  assert.throws(() => dxfPaths(drawing([...line, 31, 2])), /XY plane/);
  assert.throws(() => dxfPaths(drawing([...line, 21, 7])), /Duplicate/);
  assert.throws(() => dxfPaths(drawing([0, 'POLYLINE', 0, 'VERTEX'])), /Incomplete/);
  assert.throws(() => dxfPaths(drawing([0, 'LWPOLYLINE', 90, 3, 10, 1, 20, 2])), /count/);
  assert.throws(() => dxfPaths(drawing(line.slice(0, -2))), /coordinate/);
  assert.throws(() => dxfPaths(drawing([...line.slice(0, -1), '1mm'])), /coordinate/);
  assert.throws(() => dxfPaths(drawing(line, 99)), /units/);
  assert.throws(() => dxfPaths(drawing(Array(340).fill(circle).flat())), /Simplify/);
});
