import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { importJob, parsePlacements, validateImport } from '../simulation/import.js';
import { pulseBoard, pulsePlacements } from '../simulation/pulse.js';

const header = 'Ref,Val,Package,PosX,PosY,Rot,Side';
const parse = (...lines) => parsePlacements([header, ...lines].join('\n'));

test('KiCad placements preserve spacing, rotation and quoted values when centred on the fixture', () => {
  const rows = parsePlacements('\uFEFF' + header + '\r\n' +
    '"U1","Driver, ""A""","SOIC-8_3.9x4.9mm_P1.27mm",123.5,-70,-90,top\r\n' +
    'C1,100n,Capacitor_SMD:C_0805_2012Metric,135.5,-75,45,Front\r\n');
  const job = importJob(rows);
  const [u, c] = job.placements;
  assert.equal(rows[0].angle, -90, 'the source angle is retained before conversion to the nozzle frame');
  assert.equal(u.value, 'Driver, "A"');
  assert.deepEqual([u.type, c.type, u.angle, c.angle], ['ic', 'capacitor', -180, 45]);
  assert.deepEqual([c.x - u.x, c.y - u.y], [12, -5]);
  assert.deepEqual([(u.x + c.x) / 2, (u.y + c.y) / 2], [pulseBoard.x, pulseBoard.y]);
  assert.deepEqual(validateImport(JSON.parse(JSON.stringify(job))), job);
});

test('Feeder mapping applies to a whole group and rejects incompatible or overloaded reels', () => {
  const rows = parse('D1,Amber,StatusLight,0,0,0,top', 'D2,Amber,StatusLight,0,9,0,top');
  assert.throws(() => importJob(rows), /Choose a feeder/);
  const job = importJob(rows, { [rows[0].group]: 'led' });
  assert.deepEqual(job.placements.map(p => p.type), ['led', 'led']);
  const resistors = parse('R1,100,R_0603,0,0,0,top', 'R2,330,R_0603,3,0,0,top');
  assert.throws(() => importJob(resistors, { [resistors[0].group]: 'ic' }), /R1 needs slot 16/);
  assert.throws(() => importJob(resistors), /one value/);
  const tooMany = parse(...Array.from({ length: 7 }, (_, i) => 'U' + i + ',A,SOIC-8,' + i * 8 + ',0,0,top'));
  assert.throws(() => importJob(tooMany), /slot 21 holds up to 6/i);
});

test('CSV and restored jobs reject ambiguous rows, unsupported sides and unreachable placements', () => {
  assert.throws(() => parse('R1,A,R_0603,0,0,0,bottom'), /top side/);
  assert.throws(() => parse('R1,A,R_0603,,0,0,top'), /Invalid position/);
  assert.throws(() => parse('R1,"A,R_0603,0,0,0,top'), /closing quote/);
  assert.throws(() => parse('R1,A,R_0603,4,0,0,top', 'r1,A,R_0603,0,0,0,top'), /Duplicate/);
  const pair = (x, y) => importJob(parse('R1,A,R_0603,0,0,0,top', 'R2,A,R_0603,' + x + ',' + y + ',90,top'));
  assert.throws(() => pair(1, 1), /overlaps/);
  assert.throws(() => pair(78, 62), /fiducial/);
  assert.throws(() => pair(90, 0), /fixture/);
  const saved = pair(12, 12);
  saved.placements[0].angle = NaN;
  assert.throws(() => validateImport(saved), /Invalid position/);
});

test('0603 values select separate reels and old jobs can keep their original slot', () => {
  const rows = parse('R1,330R,R_0603,0,0,0,top', 'R2,680 kΩ,R_0603,3,0,0,top', 'R3,1M0,R_0603,6,0,0,top');
  const job = importJob(rows);
  assert.deepEqual(job.placements.map(p => p.type), ['resistor', 'r680k', 'r1m']);
  const legacy = { name: job.name, placements: [{ ...job.placements[1], type: 'resistor' }] };
  assert.deepEqual(validateImport(legacy), legacy);
});

test('The downloadable KiCad job lands all 42 parts in the built-in board’s nozzle frame', async () => {
  const file = new URL('../hardware/pulse-12/pulse-12-top.csv', import.meta.url);
  const rows = parsePlacements(await readFile(file, 'utf8'));
  const job = importJob(rows);
  assert.equal(job.placements.length, pulsePlacements.length);
  for (const target of pulsePlacements) {
    const p = job.placements.find(item => item.ref === target.ref);
    assert.equal(p?.type, target.type, target.ref);
    assert.ok(Math.hypot(p.x - target.x, p.y - target.y) < .000002, target.ref);
    assert.equal(p.angle, target.angle, target.ref);
  }
});
