import assert from 'node:assert/strict';
import test from 'node:test';
import { parseVector, maxVectorBytes, svgPaths } from '../processes/laser/vectors.js';

const parse = (content, attrs = '') => parseVector('<svg ' + attrs + '>' + content + '</svg>', 'panel.SVG');
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, actual + ' vs ' + expected);
const closed = p => assert.deepEqual(p.at(-1), p[0]);

test('SVG imports centre the outlines, preserve scale and separate compound paths', () => {
  const xml = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" ' +
    'width="100mm" height="8cm" viewBox="10 40 200 160">' +
    '<path d="M20 50h80v60H20z m20 20 40 0 0 20 -40 0 z"/></svg>';
  const { width, height, size, paths } = parseVector(xml, 'rectangle.svg');
  near(width, 40);
  near(height, 30);
  near(size, 50);
  assert.equal(paths.length, 2);
  paths.forEach(closed);
  assert.deepEqual(paths[0], [[-.8,-.6],[.8,-.6],[.8,.6],[-.8,.6],[-.8,-.6]]);
  assert.deepEqual(paths[1][0], [-.4,-.2]);
  assert.deepEqual(svgPaths(xml), paths);
  const [loop, tail] = parse('<path d="M0 0h12v12zL40 10"/>').paths;
  closed(loop);
  assert.equal(tail.length, 2);
  assert.deepEqual(tail[0], loop[0]);
});

test('zero-length moves and redundant closing vertices are removed before planning', () => {
  const { paths } = parse('<path d="M1 1h0 M.1 .1h.3v.3h-.3v-.3z"/>' +
      '<polygon points="0,0 2,0 2,0 2,2 0,0 0,0"/>');
  assert.deepEqual(paths.map(p => p.length), [5, 4]);
  paths.forEach(closed);
});

test('SVG physical lengths, pixel defaults and viewBox aspect ratio determine the true dimensions', () => {
  const rect = '<rect width="96" height="48"/>';
  for (const attrs of ['', 'viewBox="0 0 96 48"', 'width="1in" viewBox="0 0 96 48"']) {
    const shape = parse(rect, attrs);
    near(shape.width, 25.4);
    near(shape.height, 12.7);
  }
  const attrs = 'width="80mm" height="80mm" viewBox="0 0 96 48"';
  near(parse(rect, attrs).height, 40);
  near(parse(rect, attrs + ' preserveAspectRatio="none"').height, 80);
  near(parse('<line x1="12pt" x2="7pc"/>').size, 25.4);
  const circle = parse('<circle cx="2mm" r="1cm"/>');
  near(circle.size, 20);
  closed(circle.paths[0]);
});

test('SVG transforms are applied in order through groups and hidden or uninstanced paths stay out', () => {
  const shape = parse(
    '<defs><circle r="90"/></defs><g style="display: none"><rect width="80" height="80"/></g>' +
    '<circle r="50" opacity="0"/><ellipse rx="50" ry="20" style="opacity:0"/>' +
    '<g transform="translate(2,4) scale(2)"><polyline points="0,0 4,0 4,1" transform="rotate(90)"/></g>' +
    '<polygon points="0 0 1 0 0 1" transform="matrix(1 0 0 1 4 0)"/>',
    'width="20mm" viewBox="0 0 20 20"');
  near(shape.width, 5);
  near(shape.height, 12);
  near(shape.size, 13);
  assert.equal(shape.paths[0].length, 3);
  near(shape.paths[0][2][0], -5/13);
  closed(shape.paths[1]);
});

test('curves and elliptical arcs are sampled with their endpoints and sharp corners retained', () => {
  const { paths } = parse('<path d="M0 0Q5 10 10 0T20 0 C21 5 24 5 25 0S28 -5 30 0 A5 5 0 0 1 40 0Z"/>' +
      '<rect width="8" height="6" rx="1"/><ellipse cx="8" rx="4" ry="1"/>');
  assert.equal(paths.length, 3);
  for (const path of paths) {
    assert.ok(path.length > 10);
    closed(path);
    assert.ok(path.every(p => Math.hypot(...p) <= 1 + 1e-10));
  }
  const retraced = parse('<path d="M0 0 Q100 0 0 0"/>', 'width="100mm" viewBox="0 0 100 50"');
  near(retraced.width, 50);
});

test('invalid geometry, unsupported content and oversized inputs fail rather than yielding partial marks', () => {
  const line = '<line x2="10"/>';
  for (const extra of ['<text>Hi</text>', '<image/>', '<use href="#a"/>', '<script/>', '<style/>',
    '<g clip-path="url(#x)"/>', '<g onclick="alert()"/>', '<path d="M0 0L5"/>', '<g transform="scale(?)"/>', '<line x1="10%"/>']) {
    assert.throws(() => parse(line + extra), /SVG|stylesheets/);
  }
  assert.throws(() => parse(''), /outlines/);
  assert.throws(() => parse(line, 'viewBox="0 0 0 0"'), /viewBox/);
  assert.throws(() => parse('<g>'), /Malformed/);
  assert.throws(() => parseVector('<!DOCTYPE svg><svg/>', 'a.svg'), /DOCTYPE/);
  assert.throws(() => parseVector('<svg/>', 'a.txt'), /SVG or DXF/);
  assert.throws(() => parseVector('é'.repeat(maxVectorBytes / 2 + 1), 'a.svg'), /1 MiB/);
  assert.throws(() => parse('<g>'.repeat(34) + line + '</g>'.repeat(34)), /Simplify/);
  assert.throws(() => parse('<circle r="50000000"/>'), /Simplify/);
});
