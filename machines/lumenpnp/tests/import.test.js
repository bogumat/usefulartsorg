import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync } from 'three/addons/libs/fflate.module.js';
import { readBoardFile } from '../simulation/board-file.js';
import { readFile } from 'node:fs/promises';
import {
  assignFeeder, autoAssign, feederGroups, importJob, importRows, parsePlacements, validateImport,
} from '../simulation/import.js';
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
  assert.throws(() => importJob(rows), /Choose a package/);
  const sizes = parse('C1,100n,0603,0,0,0,top', 'R1,330R,0603,5,0,0,top');
  assert.deepEqual(sizes.map(p => p.suggested), ['', 'resistor'], 'a size alone cannot identify a resistor');
  const job = importJob(rows, { [rows[0].group]: 'led' });
  assert.deepEqual(job.placements.map(p => p.type), ['led', 'led']);
  const resistors = parse('R1,100,R_0603,0,0,0,top', 'R2,330,R_0603,3,0,0,top');
  assert.throws(() => importJob(resistors, { [resistors[0].group]: 'ic' }), /R1 needs 8 mm/);
  assert.throws(() => importJob(resistors, { [resistors[0].group]: 'resistor', [resistors[1].group]: 'resistor' }), /one value/);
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
  const { kind, ...oldPart } = job.placements[1];
  const legacy = { name: job.name, placements: [{ ...oldPart, type: 'resistor' }] };
  assert.deepEqual(validateImport(legacy).placements[0], { ...legacy.placements[0], kind });
});

test('Group assignments reserve Pulse values and swap complete reels on compatible slots', () => {
  const rows = parse('C1,100n,C_0805,0,0,0,top', 'C2,1uF,C_0805,5,0,0,top', 'C3,100n,C_0805,10,0,0,top',
    'R1,47R,R_0603,15,0,0,top', 'R2,330R,R_0603,20,0,0,top', 'U1,Timer,SOIC-8,30,0,0,top');
  const groups = feederGroups(rows);
  const [bypass, timing] = groups;
  assert.deepEqual(bypass.refs, ['C1', 'C3']);
  const mapping = autoAssign(groups);
  assert.equal(new Set(Object.values(mapping).map(m => m.type)).size, groups.length);
  assert.equal(mapping[timing.group].type, 'capacitor');
  assert.equal(mapping[rows[4].group].type, 'resistor');
  const swap = assignFeeder(groups, mapping, bypass.group, { type: 'resistor' });
  assert.equal(swap[rows[4].group].type, mapping[bypass.group].type);
  const job = importJob(rows, swap);
  for (const i of [0, 2]) {
    assert.equal(job.placements[i].type, 'resistor');
    assert.equal(job.placements[i].kind, 'capacitor');
  }
  assert.deepEqual(validateImport(JSON.parse(JSON.stringify(job))), job);
  assert.equal(assignFeeder(groups, swap, bypass.group, { type: 'ic' }), swap);
  const empty = assignFeeder(groups, swap, bypass.group, { type: '' });
  assert.throws(() => importJob(rows, empty), /8 mm feeder for C1/);
});

test('Changing a substitute preserves KiCad rotation and uses the new package size and tape', () => {
  const rows = parse('Q1,Driver,OddPart,0,0,180,top', 'R1,330,R_0603,3,0,0,top');
  const groups = feederGroups(rows), key = rows[0].group;
  const initial = autoAssign(groups);
  assert.deepEqual(initial[key], { type: '', kind: '' });
  const mapping = assignFeeder(groups, initial, key, { kind: 'transistor' });
  const swapped = assignFeeder(groups, mapping, key, { type: 'r1m' });
  assert.deepEqual(autoAssign(groups, swapped), mapping, 'auto-assign keeps the selected substitute');
  const job = importJob(rows, swapped);
  assert.equal(job.placements[0].angle, 90);
  const reopened = importRows(job);
  assert.deepEqual(importJob(reopened, swapped), job);
  const resistor = assignFeeder(groups, swapped, key, { kind: 'resistor' });
  assert.equal(importJob(reopened, resistor).placements[0].angle, 180);
  const ic = assignFeeder(groups, swapped, key, { kind: 'ic' });
  assert.equal(ic[key].type, 'ic');
  assert.throws(() => importJob(reopened, ic), /overlaps/);
});

test('Excess groups remain unassigned without displacing a reel or crossing tape widths', () => {
  const rows = parse(...Array.from({ length: 8 }, (_, i) => 'R' + i + ',' + i + ',R_0603,' + i * 5 + ',0,0,top'));
  const groups = feederGroups(rows);
  const mapping = autoAssign(groups);
  const last = groups[7].group, first = groups[0].group;
  assert.deepEqual(mapping[last], { type: '', kind: 'resistor' });
  const changed = assignFeeder(groups, mapping, last, { type: mapping[first].type });
  assert.equal(changed[first].type, '');
  assert.throws(() => importJob(rows, changed), /8 mm feeder for R0/);
  const dual = parse('U1,A,SOIC-8,0,0,0,top', 'U2,B,SOIC-8,9,0,0,top');
  assert.throws(() => importJob(dual), /12 mm feeder for U2/);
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

test('The project ZIP imports its placement CSV beside the BOM and keeps the plot origin on remap', async () => {
  const read = name => readFile(new URL('../hardware/pulse-12/' + name, import.meta.url));
  const names = JSON.parse(await read('archive.json'));
  const files = {};
  for (const name of names) files['pulse-12/' + name] = await read(name);
  const { name, rows, artwork } = readBoardFile(zipSync(files), 'pulse-12.zip');
  const job = importJob(rows, {}, name, artwork);
  assert.equal(job.placements.length, 42);
  assert.equal(job.artwork.holes.length, 26);
  const [one] = importRows(job);
  const sparse = importJob([one], {}, name, artwork);
  assert.deepEqual(sparse.placements[0], job.placements[0], 'a single part stays on its pads');
  assert.deepEqual(validateImport(JSON.parse(JSON.stringify(sparse))), sparse);
  const positions = files['pulse-12/pulse-12-top.csv'];
  assert.throws(() => readBoardFile(zipSync({ 'x.csv': positions }), name), /Edge.Cuts/);
  assert.throws(() => readBoardFile(zipSync({ 'x.csv': positions, 'y.csv': positions }), name), /one top-side/);
  assert.throws(() => readBoardFile(zipSync({ 'x.csv': new Uint8Array(65537) }), name), /64 KiB/);
  assert.throws(() => readBoardFile(positions, name), /ZIP/);
});
